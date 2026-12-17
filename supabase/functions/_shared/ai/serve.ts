// Deno entry for the AI server function (ADR 062). One deployment per schema: `ai` serves public,
// `ai-pre` serves pre. The provider key (AI_PROVIDER_KEY) and the service key stay in this
// runtime; model ids come from the ledger's price table and never reach the browser.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0'
import {
  AiError,
  allowedOrigin,
  hasLocalTools,
  isOAuthToken,
  ledgerError,
  makeAssistants,
  parseRequest,
  sse,
  tokens,
  type Plan,
  type Schema,
} from './core.ts'
import {
  BATCH_IMPORT_OUTPUT,
  EntryScanner,
  IMPORT_BODY_BYTES,
  completedEntries,
  importResult,
} from './importer.ts'
import { forgePlan, parseForgeInput, tableResult } from './forge.ts'
import { parseProseInput, prosePlan, proseSource, type ProseContext } from './chronicle.ts'
import { runTool, type Db, type ToolScope } from './tools.ts'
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

/** The caller's own database view: RLS decides what Rytta's tools read (ADR 062, decision 3). */
function callerDb(url: string, token: string, schema: Schema, user: string): Db {
  const db = createClient(url, anonKey(), {
    db: { schema },
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return {
    user,
    async rpc(name, args) {
      const { data, error } = await db.rpc(name, args)
      if (error) throw new Error('tool_failed')
      return data
    },
    async select(table, columns, filters, limit = 200) {
      let query = db.from(table).select(columns).limit(limit)
      for (const [column, value] of Object.entries(filters)) query = query.eq(column, value)
      const { data, error } = await query
      if (error) throw new Error('tool_failed')
      return (data ?? []) as unknown as Record<string, unknown>[]
    },
  }
}

/** What an adventure reads up front, since a batch request cannot call tools (RYT-195). */
async function adventureContext(scope: ToolScope): Promise<string> {
  const parts = await Promise.all([
    runTool(scope, 'party', {}),
    runTool(scope, 'search_creatures', {}),
    runTool(scope, 'campaign_items', {}),
    runTool(scope, 'quests', {}),
  ])
  return ['Party', 'Creatures', 'Items', 'Quests']
    .map((label, at) => `${label}: ${parts[at]}`)
    .join('\n\n')
}

/** RYT-218: what a chapter's prose reads, through the caller's own session. Only the chapter's
 * pen holder may ask, and only for the version they see. */
async function chapterProse(scope: ToolScope, input: unknown, user: string) {
  const prose = parseProseInput(input)
  type Page = {
    revision: number
    writer: { id: string } | null
    body: unknown
    pictures?: { id: string; caption?: string; dm_only?: boolean }[]
  }
  type Cast = {
    people?: {
      id: string
      name: string
      dm_only?: boolean
      facts?: { id: string; kind: string; body: string; dm_only?: boolean }[]
    }[]
  }
  let page: Page
  let cast: Cast
  try {
    page = (await scope.db.rpc('get_chronicle_chapter', {
      target_campaign: scope.campaignId,
      target_chapter: prose.chapterId,
    })) as Page
    cast = (await scope.db.rpc('get_chronicles', { target_campaign: scope.campaignId })) as Cast
  } catch {
    throw new AiError('forbidden', 403)
  }
  if (page?.writer?.id !== user) throw new AiError('pen_taken', 409)
  if (page.revision !== prose.revision) throw new AiError('stale', 409)
  // The chapter is read by the whole table, so the prompt only ever holds what Players may see,
  // even when the DM holds the pen: no DM-only person, fact or picture names a thing on the page.
  const context: ProseContext = { people: {}, facts: {}, captions: {} }
  for (const person of cast?.people ?? []) {
    if (person.dm_only) continue
    context.people[person.id] = person.name
    for (const fact of person.facts ?? [])
      if (fact.kind === 'milestone' && !fact.dm_only)
        context.facts[fact.id] = { person: person.name, body: fact.body }
  }
  for (const picture of page.pictures ?? [])
    if (!picture.dm_only) context.captions[picture.id] = picture.caption ?? ''
  const plan = prosePlan(prose, proseSource(page.body, context))
  return { content: plan.content, maxOutputTokens: plan.maxOutputTokens }
}

const blockText = (content: unknown[]) =>
  content
    .map((block) =>
      block && typeof block === 'object' && (block as { type?: string }).type === 'text'
        ? String((block as { text?: string }).text ?? '')
        : '',
    )
    .join('')

/** The ledger refusals the panel counts (the `forbidden` code covers every access refusal). */
const refusalReasons = new Set([
  'forbidden',
  'ai_disabled',
  'ai_rate',
  'ai_budget',
  'ai_unconfigured',
])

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

  /**
   * RYT-196 (P9 A): a refusal before the provider is counted for the panel after the answer is
   * sent; it never delays or changes the answer.
   */
  function recordRefusal(
    user: string,
    request: { campaignId: string | null; assistant: string },
    code: string,
  ) {
    if (!refusalReasons.has(code)) return
    const work = Promise.resolve(
      ledger
        .rpc('ai_refused', {
          p_user: user,
          p_campaign: request.campaignId,
          p_assistant: request.assistant,
          p_reason: code,
        })
        .abortSignal(AbortSignal.timeout(5_000)),
    ).then(
      () => undefined,
      () => undefined,
    )
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work)
  }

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

  /** A batch job's state; once the provider ends it, the result is validated and settled. */
  async function pollJob(id: string, user: string) {
    const { data, error } = await ledger.rpc('ai_job', { p_request: id })
    if (error) throw new AiError('ledger_unavailable', 503)
    const row = data as {
      user_id: string
      assistant: string
      state: string
      batch_id: string | null
      cost_usd: number
      error: string | null
      result: unknown
    } | null
    if (!row || row.user_id !== user) throw new AiError('not_found', 404)
    if (row.state === 'settled')
      return { state: 'done', result: row.result, costUsd: Number(row.cost_usd) }
    if (row.state !== 'reserved') return { state: 'failed', error: row.error ?? row.state }
    if (!row.batch_id) return { state: 'queued' }
    let status: string
    try {
      status = (await provider.messages.batches.retrieve(row.batch_id)).processing_status
    } catch {
      return { state: 'running' }
    }
    if (status !== 'ended') return { state: 'running' }
    try {
      for await (const item of await provider.messages.batches.results(row.batch_id)) {
        const entry = item as unknown as {
          custom_id: string
          result: {
            type: string
            message?: {
              content: unknown[]
              usage?: Parameters<typeof tokens>[0]
              stop_reason?: string | null
            }
          }
        }
        if (entry.custom_id !== id) continue
        if (entry.result.type !== 'succeeded' || !entry.result.message) {
          await settle(id, 'failed', tokens(undefined), entry.result.type, null)
          return { state: 'failed', error: entry.result.type }
        }
        const message = entry.result.message
        const text = blockText(message.content)
        let result: unknown
        try {
          result =
            row.assistant === 'importer'
              ? message.stop_reason === 'max_tokens'
                ? { entries: completedEntries(text), truncated: true }
                : importResult(text)
              : tableResult(text)
        } catch {
          await settle(id, 'failed', tokens(message.usage), 'bad_output', null)
          return { state: 'failed', error: 'bad_output' }
        }
        const costUsd = await settle(id, 'settled', tokens(message.usage), null, result)
        return { state: 'done', result, costUsd }
      }
    } catch {
      return { state: 'running' }
    }
    await settle(id, 'failed', tokens(undefined), 'missing', null)
    return { state: 'failed', error: 'missing' }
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
      if (isOAuthToken(token)) throw new AiError('forbidden', 403)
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
      // Reading a job needs no input: only its owner gets its state and result.
      if (request.job === 'poll')
        return json(200, { job: await pollJob(request.requestId, who.user.id) })
      if (size > assistant.maxBodyBytes) throw new AiError('too_large', 413)
      let plan: Plan
      try {
        plan = assistant.plan(request.input)
      } catch {
        throw new AiError('invalid_request', 400)
      }
      // A Library import or draft has no campaign; everything else names its campaign.
      if (plan.target && (plan.target === 'library') !== (request.campaignId === null))
        throw new AiError('invalid_request', 400)
      const batch = request.job !== null
      if (batch && request.assistant !== 'forge' && request.assistant !== 'importer')
        throw new AiError('invalid_request', 400)
      if (plan.batchOnly && request.job === null) throw new AiError('invalid_request', 400)
      const scope: ToolScope | null =
        request.campaignId && plan.language
          ? {
              db: callerDb(url, token, schema, who.user.id),
              campaignId: request.campaignId,
              language: plan.language,
            }
          : null

      // An adventure reads the campaign up front: a batch request cannot call tools.
      if (request.job === 'submit' && request.assistant === 'forge' && plan.batchOnly) {
        if (!scope) throw new AiError('invalid_request', 400)
        const withContext = forgePlan(parseForgeInput(request.input), await adventureContext(scope))
        plan = {
          ...plan,
          content: withContext.content,
          tools: [],
          extraInputTokens: 0,
          maxTurns: 1,
        }
      } else if (batch)
        // A long document has no time limit as a job: room for about 50 entries.
        plan = {
          ...plan,
          tools: [],
          streamEntries: false,
          maxTurns: 1,
          extraInputTokens: 0,
          maxOutputTokens: Math.max(plan.maxOutputTokens, BATCH_IMPORT_OUTPUT),
        }

      if (plan.kind === 'chapter-prose') {
        if (!scope || batch) throw new AiError('invalid_request', 400)
        plan = { ...plan, ...(await chapterProse(scope, request.input, who.user.id)) }
      }

      // The input is counted by the provider before anything is reserved, so a photo or a PDF
      // reserves what it really costs; a fetched page adds its cap per turn.
      const { data: model, error: modelError } = await ledger.rpc('ai_model', {
        p_tier: plan.tier,
      })
      if (modelError) throw new AiError('ledger_unavailable', 503)
      if (typeof model !== 'string' || !model) {
        recordRefusal(who.user.id, request, 'ai_unconfigured')
        throw new AiError('ai_unconfigured', 503)
      }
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
        p_batch: batch,
        // A Player's Forge draft (RYT-221) and a chapter's prose (RYT-218) name themselves: the
        // ledger lets a Player reserve only those.
        p_kind: batch
          ? (plan.kind ?? null)
          : plan.kind === 'proposal' || plan.kind === 'chapter-prose'
            ? plan.kind
            : null,
      })
      if (reserveError) {
        const refusal = ledgerError(reserveError)
        recordRefusal(who.user.id, request, refusal.code)
        throw refusal
      }
      const r = reservation as {
        status: 'reserved' | 'replay'
        state?: string
        result?: unknown
        model?: string
        fallback_model?: string | null
        max_output_tokens?: number
      }
      if (r.status === 'replay')
        return batch
          ? json(200, { job: await pollJob(request.requestId, who.user.id) })
          : json(200, { replay: true, state: r.state, result: r.result ?? null })
      reserved = true

      if (batch) {
        // Half price and no time limit: the app polls the job until it ends (P18 A, P20 A).
        let batchId: string
        try {
          const created = await provider.messages.batches.create({
            requests: [
              {
                custom_id: request.requestId,
                params: {
                  model: r.model!,
                  max_tokens: r.max_output_tokens!,
                  system,
                  messages: [{ role: 'user', content: plan.content }],
                  ...(plan.schema || plan.effort
                    ? {
                        output_config: {
                          ...(plan.schema
                            ? { format: { type: 'json_schema', schema: plan.schema } }
                            : {}),
                          ...(plan.effort ? { effort: plan.effort } : {}),
                        },
                      }
                    : {}),
                },
              },
            ],
          } as unknown as Parameters<typeof provider.messages.batches.create>[0])
          batchId = created.id
        } catch {
          throw new AiError('provider_unavailable', 503)
        }
        const { error: attachError } = await ledger.rpc('ai_job_attach', {
          p_request: request.requestId,
          p_batch: batchId,
        })
        if (attachError) console.error('ai job attach failed', attachError.code ?? 'unknown')
        reserved = false
        return json(200, { job: { state: 'queued' } })
      }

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
      const openStream = (messages: unknown[], maxTokens: number, last: boolean) => {
        // The last turn allowed must answer: Rytta's tools are offered but cannot be called.
        const params = {
          ...base,
          ...(last && plan.tools.length ? { tool_choice: { type: 'none' } } : {}),
          max_tokens: maxTokens,
          messages,
        }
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
      const localTools = hasLocalTools(plan)
      const work = (async () => {
        let text = ''
        let scanner = new EntryScanner()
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
            current = openStream(messages, left, turn === plan.maxTurns - 1)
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
            if (final.stop_reason === 'tool_use' && localTools && scope) {
              // Rytta's read-only tools run here with the caller's session; only the last turn's
              // text is the answer.
              messages.push({ role: 'assistant', content: final.content })
              const results = []
              for (const block of final.content as {
                type?: string
                id?: string
                name?: string
                input?: unknown
              }[]) {
                if (block.type !== 'tool_use') continue
                send('step', { tool: block.name })
                results.push({
                  type: 'tool_result',
                  tool_use_id: block.id,
                  content: await runTool(scope, block.name ?? '', block.input),
                })
              }
              messages.push({ role: 'user', content: results })
              text = ''
              scanner = new EntryScanner()
              continue
            }
            if (final.stop_reason === 'refusal') throw new AiError('refused', 422)
            let result: unknown
            if (final.stop_reason === 'max_tokens' && plan.streamEntries)
              result = { entries: completedEntries(text), truncated: true }
            else if (final.stop_reason === 'max_tokens') throw new AiError('too_long', 422)
            else {
              try {
                result = assistant.result(text, plan)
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
