// Deno entry for the AI server function (ADR 062). One deployment per schema: `ai` serves public,
// `ai-pre` serves pre. The provider key (AI_PROVIDER_KEY) and the service key stay in this
// runtime; model ids come from the ledger's price table and never reach the browser.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0'
import {
  AiError,
  allowedOrigin,
  ledgerError,
  makeAssistants,
  parseRequest,
  sse,
  tokens,
  type Plan,
  type Schema,
} from './core.ts'
import { EntryScanner, IMPORT_BODY_BYTES, completedEntries } from './importer.ts'
import bundle from './import-schema.json' with { type: 'json' }

const env = (name: string) => Deno.env.get(name) ?? ''

function serviceKey(): string {
  const legacy = env('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  try {
    const keys = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>
    return keys.default ?? Object.values(keys)[0] ?? ''
  } catch {
    return ''
  }
}

function anonKey(): string {
  const legacy = env('SUPABASE_ANON_KEY')
  if (legacy) return legacy
  try {
    const keys = JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}') as Record<string, string>
    return keys.default ?? Object.values(keys)[0] ?? ''
  } catch {
    return ''
  }
}

type Counts = ReturnType<typeof tokens>

/** The request body, refused as soon as it passes the limit (a chunked body has no length). */
async function boundedText(req: Request, limit: number): Promise<string> {
  if (!req.body) return ''
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      throw new AiError('too_large', 413)
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    all.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(all)
}
const assistants = makeAssistants(bundle)
const add = (a: Counts, b: Counts): Counts => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
})
interface ProviderStream extends AsyncIterable<{
  type: string
  delta?: { type: string; text?: string }
  message?: { usage?: Parameters<typeof tokens>[0] }
  usage?: { output_tokens?: number | null }
}> {
  finalMessage(): Promise<{
    stop_reason?: string | null
    usage?: Parameters<typeof tokens>[0]
    content: unknown[]
  }>
  abort(): void
}
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined

export function serveAi(schema: Schema) {
  const url = env('SUPABASE_URL')
  const ledger = createClient(url, serviceKey(), {
    db: { schema },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const auth = createClient(url, anonKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const provider = new Anthropic({ apiKey: env('AI_PROVIDER_KEY'), maxRetries: 1 })

  async function settle(
    id: string,
    state: 'settled' | 'failed',
    usage: Counts,
    error: string | null,
    result: unknown,
  ) {
    const { data, error: settleError } = await ledger.rpc('ai_settle', {
      p_request: id,
      p_state: state,
      p_input_tokens: usage.input,
      p_output_tokens: usage.output,
      p_cache_read_tokens: usage.cacheRead,
      p_cache_write_tokens: usage.cacheWrite,
      p_error: error,
      p_result: result,
    })
    // An unsettled request expires after ten minutes and is charged its reserved maximum.
    if (settleError) console.error('ai settle failed', settleError.code ?? 'unknown')
    return Number((data as { cost_usd?: number } | null)?.cost_usd ?? 0)
  }

  Deno.serve(async (req) => {
    const origin = allowedOrigin(schema, req.headers.get('origin'))
    const cors: Record<string, string> = origin
      ? {
          'access-control-allow-origin': origin,
          'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
          'access-control-allow-methods': 'POST, OPTIONS',
          vary: 'origin',
        }
      : {}
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
      })

    if (req.method === 'OPTIONS')
      return new Response(null, { status: origin ? 204 : 403, headers: cors })
    if (req.method !== 'POST') return json(405, { code: 'method_not_allowed' })

    let reserved = false
    let requestId = ''
    try {
      const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
      const { data: who, error: authError } = await auth.auth.getUser(token)
      if (authError || !who.user) throw new AiError('unauthorized', 401)
      if (!env('AI_PROVIDER_KEY')) throw new AiError('ai_unconfigured', 503)

      if (Number(req.headers.get('content-length') ?? 0) > IMPORT_BODY_BYTES)
        throw new AiError('too_large', 413)
      const raw = await boundedText(req, IMPORT_BODY_BYTES)
      const size = new TextEncoder().encode(raw).length
      let body: unknown
      try {
        body = JSON.parse(raw)
      } catch {
        throw new AiError('invalid_request', 400)
      }
      const request = parseRequest(body)
      requestId = request.requestId
      const assistant = assistants[request.assistant]
      if (!assistant) throw new AiError('not_available', 501)
      if (size > assistant.maxBodyBytes) throw new AiError('too_large', 413)
      let plan: Plan
      try {
        plan = assistant.plan(request.input)
      } catch {
        throw new AiError('invalid_request', 400)
      }
      // A Library import has no campaign; a campaign import names its campaign.
      const target = (request.input as { target?: unknown } | null)?.target
      if (
        request.assistant === 'importer' &&
        (target === 'library') !== (request.campaignId === null)
      )
        throw new AiError('invalid_request', 400)

      // The input is counted by the provider before anything is reserved, so a photo or a PDF
      // reserves what it really costs; a fetched page adds its cap per turn.
      const { data: model, error: modelError } = await ledger.rpc('ai_model', {
        p_tier: plan.tier,
      })
      if (modelError) throw new AiError('ledger_unavailable', 503)
      if (typeof model !== 'string' || !model) throw new AiError('ai_unconfigured', 503)
      const system = [{ type: 'text', text: plan.system, cache_control: { type: 'ephemeral' } }]
      let counted: number
      try {
        const count = await provider.messages.countTokens({
          model,
          system,
          messages: [{ role: 'user', content: plan.content }],
          ...(plan.tools.length ? { tools: plan.tools } : {}),
          ...(plan.schema
            ? { output_config: { format: { type: 'json_schema', schema: plan.schema } } }
            : {}),
        } as unknown as Parameters<typeof provider.messages.countTokens>[0])
        counted = count.input_tokens
      } catch {
        throw new AiError('provider_unavailable', 503)
      }
      const inputBound = (counted + plan.extraInputTokens) * plan.maxTurns

      const { data: reservation, error: reserveError } = await ledger.rpc('ai_reserve', {
        p_request: request.requestId,
        p_user: who.user.id,
        p_campaign: request.campaignId,
        p_assistant: request.assistant,
        p_tier: plan.tier,
        p_input_tokens: inputBound,
        p_max_output_tokens: plan.maxOutputTokens,
      })
      if (reserveError) throw ledgerError(reserveError)
      const r = reservation as {
        status: 'reserved' | 'replay'
        state?: string
        result?: unknown
        model?: string
        fallback_model?: string | null
        max_output_tokens?: number
      }
      if (r.status === 'replay')
        return json(200, { replay: true, state: r.state, result: r.result ?? null })
      reserved = true

      const outputConfig = {
        ...(plan.schema ? { format: { type: 'json_schema', schema: plan.schema } } : {}),
        ...(plan.effort ? { effort: plan.effort } : {}),
      }
      const base = {
        model: r.model!,
        system,
        ...(plan.tools.length ? { tools: plan.tools } : {}),
        ...(Object.keys(outputConfig).length ? { output_config: outputConfig } : {}),
      }
      const openStream = (messages: unknown[], maxTokens: number) => {
        const params = { ...base, max_tokens: maxTokens, messages }
        return (r.fallback_model
          ? provider.beta.messages.stream({
              ...params,
              betas: ['server-side-fallback-2026-07-01'],
              fallbacks: [{ model: r.fallback_model }],
            } as unknown as Parameters<typeof provider.beta.messages.stream>[0])
          : provider.messages.stream(
              params as unknown as Parameters<typeof provider.messages.stream>[0],
            )) as unknown as ProviderStream
      }

      const encoder = new TextEncoder()
      const id = request.requestId
      let controller: ReadableStreamDefaultController<Uint8Array> | undefined
      let open = true
      let current: ProviderStream | undefined
      let stopped = false
      const send = (event: string, data: unknown) => {
        if (!open || !controller) return
        try {
          controller.enqueue(encoder.encode(sse(event, data)))
        } catch {
          open = false
        }
      }
      // The provider call and the settlement run to the end unless the client goes away: "Stop"
      // (P4 A) and a lost connection both end the call and settle what it used.
      const work = (async () => {
        let text = ''
        const scanner = new EntryScanner()
        let total = tokens(undefined)
        let reported = false
        let round = tokens(undefined)
        const messages: unknown[] = [{ role: 'user', content: plan.content }]
        try {
          for (let turn = 0; turn < plan.maxTurns; turn++) {
            // The turns share the reserved output; a turn never asks for more than is left.
            const left = r.max_output_tokens! - total.output
            if (left <= 0) break
            round = tokens(undefined)
            reported = false
            current = openStream(messages, left)
            for await (const event of current) {
              // Usage seen so far, so a stream that breaks midway still settles what it used.
              if (event.type === 'message_start') round = tokens(event.message?.usage)
              if (event.type === 'message_delta')
                round = { ...round, output: event.usage?.output_tokens ?? round.output }
              if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
                const delta = event.delta.text ?? ''
                text += delta
                if (!plan.streamEntries) send('delta', { text: delta })
                else for (const entry of scanner.push(delta)) send('entry', { entry })
              }
            }
            const final = await current.finalMessage()
            round = tokens(final.usage)
            total = add(total, round)
            round = tokens(undefined)
            reported = true
            if (final.stop_reason === 'pause_turn') {
              messages.push({ role: 'assistant', content: final.content })
              continue
            }
            if (final.stop_reason === 'refusal') throw new AiError('refused', 422)
            let result: unknown
            if (final.stop_reason === 'max_tokens' && plan.streamEntries)
              result = { entries: completedEntries(text), truncated: true }
            else if (final.stop_reason === 'max_tokens') throw new AiError('too_long', 422)
            else {
              try {
                result = assistant.result(text)
              } catch {
                throw new AiError('bad_output', 502)
              }
            }
            const costUsd = await settle(id, 'settled', total, null, result)
            send('done', { result, costUsd })
            return
          }
          if (plan.streamEntries) {
            const result = { entries: completedEntries(text), truncated: true }
            const costUsd = await settle(id, 'settled', total, null, result)
            send('done', { result, costUsd })
            return
          }
          throw new AiError('too_long', 422)
        } catch (error) {
          // A turn the provider refused before starting (an HTTP error) costs nothing. A turn
          // that started, or that the client stopped, reports no final usage: charge its whole
          // input bound (a fetched page included) and its text so far, rounded up.
          const started = round.input > 0 || text.length > 0
          const partial =
            reported || (!started && !stopped)
              ? round
              : {
                  ...round,
                  input: Math.max(round.input, counted + plan.extraInputTokens),
                  output: round.output || Math.ceil(text.length / 3),
                }
          const code = stopped
            ? 'stopped'
            : error instanceof AiError
              ? error.code
              : 'provider_error'
          // The provider's status and error type say what to fix; its message never holds the
          // request's text.
          if (code === 'provider_error') {
            const failure = error as {
              status?: number
              error?: { error?: { type?: string; message?: string } }
            }
            console.error(
              'ai provider failed',
              failure.status ?? 'no status',
              failure.error?.error?.type ?? 'unknown',
              (failure.error?.error?.message ?? '').slice(0, 300),
            )
          }
          await settle(id, 'failed', add(total, partial), code, null)
          send('error', { code })
        } finally {
          open = false
          try {
            controller?.close()
          } catch {
            // Already closed by the client.
          }
        }
      })()
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work)
      const body$ = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c
        },
        cancel() {
          open = false
          stopped = true
          current?.abort()
        },
      })
      return new Response(body$, {
        headers: { ...cors, 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
      })
    } catch (error) {
      if (reserved && requestId)
        await settle(requestId, 'failed', tokens(undefined), 'provider_error', null)
      if (error instanceof AiError) return json(error.status, { code: error.code })
      console.error('ai function error', error instanceof Error ? error.name : 'unknown')
      return json(500, { code: 'internal' })
    }
  })
}
