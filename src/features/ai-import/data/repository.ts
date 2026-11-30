import { z } from 'zod'
import { config } from '@/shared/lib/config'

/** RYT-191: the importer's server calls. The provider key and model never reach the browser. */
async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new ImportError('unavailable')
  const { getSupabase, activeSchema } = await import('@/shared/api/supabase')
  return {
    db: getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!),
    // Each environment has its own function, fixed to its schema at deploy (ADR 062).
    endpoint: `${config.VITE_SUPABASE_URL}/functions/v1/${activeSchema() === 'pre' ? 'ai-pre' : 'ai'}`,
  }
}

/** A refusal or failure the sheet explains: the function's codes plus the browser's own. */
export class ImportError extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

const statusSchema = z.object({
  assistants: z.array(z.string()),
  campaign_spent_usd: z.number().nullish(),
  campaign_cap_usd: z.number().nullish(),
})
export type AiStatus = z.infer<typeof statusSchema>

export async function loadStatus(campaignId: string, signal: AbortSignal): Promise<AiStatus> {
  const { db } = await client()
  const result = await db
    .rpc('ai_my_status', { p_campaign: z.uuid().parse(campaignId) })
    .abortSignal(signal)
  if (result.error) throw new ImportError('unavailable')
  return statusSchema.parse(result.data)
}

export type ImportCall = {
  requestId: string
  campaignId: string | null
  input: Record<string, unknown>
  signal: AbortSignal
  onEntry: (entry: unknown) => void
}

const doneSchema = z.object({
  result: z.object({ entries: z.array(z.unknown()), truncated: z.boolean().optional() }),
  costUsd: z.number(),
})
export type ImportDone = { entries: unknown[]; truncated: boolean; costUsd: number }

/** One importer request: streams each finished entry, then resolves with the whole result. */
export async function callImporter(call: ImportCall): Promise<ImportDone> {
  const { db, endpoint } = await client()
  const session = (await db.auth.getSession()).data.session
  if (!session) throw new ImportError('unauthorized')
  let response: Response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      signal: call.signal,
      headers: {
        authorization: `Bearer ${session.access_token}`,
        apikey: config.VITE_SUPABASE_PUBLISHABLE_KEY!,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        requestId: call.requestId,
        assistant: 'importer',
        campaignId: call.campaignId,
        input: call.input,
      }),
    })
  } catch (error) {
    if (call.signal.aborted) throw new ImportError('stopped')
    throw new ImportError(error instanceof TypeError ? 'network' : 'unavailable')
  }
  const type = response.headers.get('content-type') ?? ''
  if (!type.includes('text/event-stream')) {
    const body = (await response.json().catch(() => ({}))) as {
      code?: string
      replay?: boolean
      result?: { entries?: unknown[] } | null
    }
    // A repeated request id returns its first result without a second provider call.
    if (response.ok && body.replay && body.result?.entries) {
      body.result.entries.forEach(call.onEntry)
      return { entries: body.result.entries, truncated: false, costUsd: 0 }
    }
    throw new ImportError(body.code ?? 'unavailable')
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
        if (event === 'entry') call.onEntry(payload.entry)
        if (event === 'error') throw new ImportError(String(payload.code ?? 'unavailable'))
        if (event === 'done') {
          const parsed = doneSchema.parse(payload)
          return {
            entries: parsed.result.entries,
            truncated: parsed.result.truncated ?? false,
            costUsd: parsed.costUsd,
          }
        }
      }
    }
  } catch (error) {
    if (error instanceof ImportError) throw error
    throw new ImportError(call.signal.aborted ? 'stopped' : 'network')
  }
  throw new ImportError(call.signal.aborted ? 'stopped' : 'network')
}
