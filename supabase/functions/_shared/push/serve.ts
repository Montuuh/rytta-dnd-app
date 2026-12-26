// Deno entry of the notice sender (RYT-264, ADR 079). One deployment per schema: `push` serves public,
// `push-pre` serves pre.
//
// The caller is the database (pg_net after a commit, or the minute tick), which has no user token, so
// the gateway's JWT check is off. What stands in for it is the wake token, in `x-rytta-push`: the
// first RPC of a run compares it, and a wrong one is a 401. The token has no authority of its own; it
// only wakes. Everything is read and marked with the project's secret key, which the platform
// injects, through four RPCs that only `service_role` may execute.
//
// Nothing is logged but five counts: no address, name, campaign, text, key or token. An error from
// the database or from a push service is never repeated: it becomes a fixed word.
import { startSender } from './core.ts'
import type { Claimed, SenderDeps, Settlement, VapidKeys } from './types.ts'

export type PushSchema = 'public' | 'pre'

/** Rows leased by one claim: more than the CPU of one run could encrypt. */
export const CLAIM_ROWS = 20
/** What the database makes: two uuids without dashes, `push_settings.wake_token`. */
const WAKE_TOKEN = /^[0-9a-f]{64}$/

type Env = { get(name: string): string | undefined }

// The only Deno API used, declared here so that Node can type-check and import this file.
declare const Deno: {
  env: Env
  serve(handler: (req: Request) => Response | Promise<Response>): unknown
}

/** The project's secret key: the new keys first, the legacy service key otherwise. */
export function serviceKey(env: Env): string {
  try {
    const keys = JSON.parse(env.get('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>
    const key = keys.default ?? Object.values(keys)[0]
    if (key) return key
  } catch {
    // fall through to the legacy key
  }
  return env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
}

/**
 * The database as the sender sees it, over the REST API with the secret key. `schema` picks the
 * copy of the four RPCs: `public` for production, `pre` for the local one.
 */
export function buildDeps(
  config: { url: string; key: string; schema: PushSchema; token: string },
  fetcher: typeof fetch,
  now: () => number,
  log: SenderDeps['log'],
): SenderDeps {
  const base = config.url.replace(/\/$/, '')
  async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
    const response = await fetcher(`${base}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: config.key,
        Authorization: `Bearer ${config.key}`,
        'Content-Type': 'application/json',
        'Content-Profile': config.schema,
        'Accept-Profile': config.schema,
      },
      body: JSON.stringify({ wake_token: config.token, ...args }),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      throw new Error('rpc_failed')
    }
    const text = await response.text()
    return text ? JSON.parse(text) : null
  }
  return {
    async claim() {
      const rows = await rpc('push_claim', { max_rows: CLAIM_ROWS })
      return rows === null || rows === undefined ? null : (rows as Claimed[])
    },
    async settle(results: Settlement[]) {
      await rpc('push_settle', { results })
    },
    async keys() {
      return ((await rpc('push_sender_keys', {})) ?? null) as VapidKeys | null
    },
    async store(keys: VapidKeys) {
      return (await rpc('push_store_sender_keys', { keys })) as VapidKeys
    },
    fetch: (input, init) => fetcher(input, init),
    now,
    log,
  }
}

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

/** The handler, apart from `Deno.serve` so that it can be tried with a false database. */
export function pushHandler(
  schema: PushSchema,
  options: {
    url: string
    key: string
    fetch: typeof fetch
    now: () => number
    log: SenderDeps['log']
    keepAlive: (work: Promise<unknown>) => void
  },
) {
  return async (req: Request): Promise<Response> => {
    // POST only; the body is never read, whatever it holds.
    if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
    const token = req.headers.get('x-rytta-push')
    if (!token || !WAKE_TOKEN.test(token) || !options.key || !options.url)
      return reply(401, { error: 'unauthorized' })
    try {
      const started = await startSender(
        buildDeps(
          { url: options.url, key: options.key, schema, token },
          options.fetch,
          options.now,
          options.log,
        ),
      )
      if (started.status === 'unauthorized') return reply(401, { error: 'unauthorized' })
      options.keepAlive(started.done)
      return reply(202, { accepted: true })
    } catch {
      return reply(503, { error: 'unavailable' })
    }
  }
}

type Runtime = { waitUntil(work: Promise<unknown>): void }

export function servePush(schema: PushSchema) {
  const env: Env = Deno.env
  const handler = pushHandler(schema, {
    url: (env.get('SUPABASE_URL') ?? '').replace(/\/$/, ''),
    key: serviceKey(env),
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
    log: (line) => console.log(JSON.stringify(line)),
    keepAlive(work) {
      const runtime = (globalThis as { EdgeRuntime?: Runtime }).EdgeRuntime
      if (runtime) runtime.waitUntil(work)
      else work.catch(() => {})
    },
  })
  Deno.serve(handler)
}
