// Deno entry for the AI server function (ADR 062). One deployment per schema: `ai` serves public,
// `ai-pre` serves pre. The provider key (AI_PROVIDER_KEY) and the service key stay in this
// runtime; model ids come from the ledger's price table and never reach the browser.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0'
import {
  AiError,
  MAX_BODY_BYTES,
  allowedOrigin,
  assistants,
  inputTokenBound,
  ledgerError,
  parseRequest,
  sse,
  tokens,
  type Schema,
} from './core.ts'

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

      if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES)
        throw new AiError('too_large', 413)
      const raw = await req.text()
      if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) throw new AiError('too_large', 413)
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
      let prompt: string
      try {
        prompt = assistant.prompt(request.input)
      } catch {
        throw new AiError('invalid_request', 400)
      }

      const { data: reservation, error: reserveError } = await ledger.rpc('ai_reserve', {
        p_request: request.requestId,
        p_user: who.user.id,
        p_campaign: request.campaignId,
        p_assistant: request.assistant,
        p_tier: assistant.tier,
        p_input_tokens: inputTokenBound(assistant.system, prompt),
        p_max_output_tokens: assistant.maxOutputTokens,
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

      const params = {
        model: r.model!,
        max_tokens: r.max_output_tokens!,
        system: [
          {
            type: 'text' as const,
            text: assistant.system,
            cache_control: { type: 'ephemeral' as const },
          },
        ],
        messages: [{ role: 'user' as const, content: prompt }],
      }
      const stream = r.fallback_model
        ? provider.beta.messages.stream({
            ...params,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: [{ model: r.fallback_model }],
          } as Parameters<typeof provider.beta.messages.stream>[0])
        : provider.messages.stream(params)

      const encoder = new TextEncoder()
      const id = request.requestId
      let controller: ReadableStreamDefaultController<Uint8Array> | undefined
      let open = true
      const send = (event: string, data: unknown) => {
        if (!open || !controller) return
        try {
          controller.enqueue(encoder.encode(sse(event, data)))
        } catch {
          open = false
        }
      }
      // The provider call and the settlement run to the end even when the client leaves.
      const work = (async () => {
        let text = ''
        let usage = tokens(undefined)
        try {
          for await (const event of stream as AsyncIterable<{
            type: string
            delta?: { type: string; text?: string }
            message?: { usage?: Parameters<typeof tokens>[0] }
            usage?: { output_tokens?: number | null }
          }>) {
            // Usage seen so far, so a stream that breaks midway still settles what it used.
            if (event.type === 'message_start') usage = tokens(event.message?.usage)
            if (event.type === 'message_delta')
              usage = { ...usage, output: event.usage?.output_tokens ?? usage.output }
            if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
              text += event.delta.text ?? ''
              send('delta', { text: event.delta.text ?? '' })
            }
          }
          const final = (await stream.finalMessage()) as {
            stop_reason?: string
            usage?: Parameters<typeof tokens>[0]
          }
          usage = tokens(final.usage)
          if (final.stop_reason === 'refusal') throw new AiError('refused', 422)
          const result = assistant.result(text)
          const costUsd = await settle(id, 'settled', usage, null, result)
          send('done', { result, costUsd })
        } catch (error) {
          const code = error instanceof AiError ? error.code : 'provider_error'
          await settle(id, 'failed', usage, code, null)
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
