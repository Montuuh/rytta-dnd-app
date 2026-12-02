import { config } from '@/shared/lib/config'

/**
 * ADR 062: the AI server function, one per environment (`ai` serves public, `ai-pre` serves pre).
 * The provider key and the model never reach the browser; this only streams what the function
 * says. Shared by the importer, the Forge and the Oracle.
 */
export type AiAssistant = 'importer' | 'forge' | 'oracle' | 'health'

/** A refusal or failure the interface explains: the function's codes plus the browser's own. */
export class AiCallError extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

export async function aiClient() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new AiCallError('unavailable')
  const { getSupabase, activeSchema } = await import('./supabase')
  return {
    db: getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!),
    endpoint: `${config.VITE_SUPABASE_URL}/functions/v1/${activeSchema() === 'pre' ? 'ai-pre' : 'ai'}`,
  }
}

export type AiCall = {
  assistant: AiAssistant
  requestId: string
  campaignId: string | null
  input: Record<string, unknown>
  signal: AbortSignal
  /** `submit` starts a batch job, `poll` reads it (RYT-195). */
  job?: 'submit' | 'poll'
  /** Each entry the model finishes (importer and content Forge). */
  onEntry?: (entry: unknown) => void
  /** Each read-only tool the function runs for the request. */
  onStep?: (tool: string) => void
}

export type AiDone = { result: unknown; costUsd: number }
export type AiJob =
  | { state: 'queued' | 'running' }
  | { state: 'done'; result: unknown; costUsd: number }
  | { state: 'failed'; error: string }

async function post(call: AiCall) {
  const { db, endpoint } = await aiClient()
  const session = (await db.auth.getSession()).data.session
  if (!session) throw new AiCallError('unauthorized')
  try {
    return await fetch(endpoint, {
      method: 'POST',
      signal: call.signal,
      headers: {
        authorization: `Bearer ${session.access_token}`,
        apikey: config.VITE_SUPABASE_PUBLISHABLE_KEY!,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        requestId: call.requestId,
        assistant: call.assistant,
        campaignId: call.campaignId,
        input: call.input,
        ...(call.job ? { job: call.job } : {}),
      }),
    })
  } catch (error) {
    if (call.signal.aborted) throw new AiCallError('stopped')
    throw new AiCallError(error instanceof TypeError ? 'network' : 'unavailable')
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** A batch job's state; `submit` starts it and returns its first state. */
export async function callAiJob(call: AiCall & { job: 'submit' | 'poll' }): Promise<AiJob> {
  const response = await post(call)
  const body = (await response.json().catch(() => ({}))) as { code?: string; job?: unknown }
  if (!response.ok || !isRecord(body.job)) throw new AiCallError(body.code ?? 'unavailable')
  const job = body.job
  if (job.state === 'done')
    return { state: 'done', result: job.result, costUsd: Number(job.costUsd ?? 0) }
  if (job.state === 'failed') return { state: 'failed', error: String(job.error ?? 'unavailable') }
  return { state: job.state === 'running' ? 'running' : 'queued' }
}

/** One streamed request: entries and steps as they come, then the whole result. */
export async function callAi(call: AiCall): Promise<AiDone> {
  const response = await post(call)
  const type = response.headers.get('content-type') ?? ''
  if (!type.includes('text/event-stream')) {
    const body = (await response.json().catch(() => ({}))) as {
      code?: string
      replay?: boolean
      result?: unknown
    }
    // A repeated request id returns its first result without a second provider call.
    if (response.ok && body.replay && body.result) {
      const entries =
        isRecord(body.result) && Array.isArray(body.result.entries) ? body.result.entries : []
      entries.forEach((entry) => call.onEntry?.(entry))
      return { result: body.result, costUsd: 0 }
    }
    throw new AiCallError(body.code ?? 'unavailable')
  }
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      let cut: number
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, cut)
        buffer = buffer.slice(cut + 2)
        const event = /^event: (.+)$/m.exec(block)?.[1]
        const data = /^data: (.+)$/m.exec(block)?.[1]
        if (!event || !data) continue
        const payload = JSON.parse(data) as Record<string, unknown>
        if (event === 'entry') call.onEntry?.(payload.entry)
        if (event === 'step' && typeof payload.tool === 'string') call.onStep?.(payload.tool)
        if (event === 'error') throw new AiCallError(String(payload.code ?? 'unavailable'))
        if (event === 'done')
          return { result: payload.result, costUsd: Number(payload.costUsd ?? 0) }
      }
    }
  } catch (error) {
    if (error instanceof AiCallError) throw error
    throw new AiCallError(call.signal.aborted ? 'stopped' : 'network')
  }
  throw new AiCallError(call.signal.aborted ? 'stopped' : 'network')
}
