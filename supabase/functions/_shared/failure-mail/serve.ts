// Deno entry of the mail about new failures (RYT-276, ADR 084): `failure-mail` serves public,
// `failure-mail-pre` serves pre, where nothing is sent unless `failure_settings.mail_on` is set.
//
// The database wakes it (pg_net after a commit, or the timer) with the wake token of the notices in
// `x-rytta-push`; a wrong one is a 401. What to write and to whom comes from an RPC that only
// `service_role` may execute. The one secret set by hand is BREVO_API_KEY: without it nothing is
// claimed, so a failure waits its day and then stays in the application alone.
//
// Nothing is logged but two counts: no address, key, text or answer of the mail service.
import { mailOf, type MailItem } from './message.ts'

export type MailSchema = 'public' | 'pre'
const WAKE_TOKEN = /^[0-9a-f]{64}$/
const MAIL_API = 'https://api.brevo.com/v3/smtp/email'
const SENDER = { name: 'Rytta', email: 'no-reply@rytta.app' }
const TIMEOUT_MS = 10_000

type Env = { get(name: string): string | undefined }
declare const Deno: {
  env: Env
  serve(handler: (req: Request) => Response | Promise<Response>): unknown
}

/** The project's secret key: the new keys first, the legacy service key otherwise. */
function serviceKey(env: Env): string {
  try {
    const keys = JSON.parse(env.get('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>
    const key = keys.default ?? Object.values(keys)[0]
    if (key) return key
  } catch {
    // fall through to the legacy key
  }
  return env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
}

type Options = {
  url: string
  /** The project's own secret key. */
  key: string
  mailKey: string
  fetch: typeof fetch
  log: (line: { sent: number; failed: number }) => void
}
type Claim = { to: string[]; items: MailItem[] }

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

/** The handler, apart from `Deno.serve` so that it can be tried with a false database. */
export function failureMailHandler(schema: MailSchema, options: Options) {
  const rpc = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    const response = await options.fetch(`${options.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: options.key,
        Authorization: `Bearer ${options.key}`,
        'Content-Type': 'application/json',
        'Content-Profile': schema,
        'Accept-Profile': schema,
      },
      body: JSON.stringify(args),
    })
    const text = await response.text()
    if (!response.ok) throw new Error('rpc_failed')
    return text ? JSON.parse(text) : null
  }
  const write = async (item: MailItem, to: string[]): Promise<boolean> => {
    const { subject, html } = mailOf(item)
    try {
      const response = await options.fetch(MAIL_API, {
        method: 'POST',
        headers: {
          'api-key': options.mailKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: SENDER,
          to: to.map((email) => ({ email })),
          subject,
          htmlContent: html,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      await response.body?.cancel().catch(() => {})
      return response.ok
    } catch {
      return false
    }
  }

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
    const token = req.headers.get('x-rytta-push')
    if (!token || !WAKE_TOKEN.test(token) || !options.key || !options.url)
      return reply(401, { error: 'unauthorized' })
    if (!options.mailKey) return reply(503, { error: 'unconfigured' })
    try {
      const claim = (await rpc('failure_mail_claim', { wake_token: token })) as Claim | null
      if (!claim) return reply(401, { error: 'unauthorized' })
      if (claim.items.length === 0) return reply(200, { sent: 0 })
      const results = await Promise.all(
        claim.items.map(async (item) => ({
          id: item.id,
          sent: claim.to.length > 0 && (await write(item, claim.to)),
        })),
      )
      // What has left must be written down, or it would leave again: a second try before giving up.
      const settled = { wake_token: token, results }
      await rpc('failure_mail_settle', settled).catch(() => rpc('failure_mail_settle', settled))
      const sent = results.filter((result) => result.sent).length
      options.log({ sent, failed: results.length - sent })
      return reply(200, { sent })
    } catch {
      return reply(503, { error: 'unavailable' })
    }
  }
}

export function serveFailureMail(schema: MailSchema) {
  const env: Env = Deno.env
  Deno.serve(
    failureMailHandler(schema, {
      url: (env.get('SUPABASE_URL') ?? '').replace(/\/$/, ''),
      key: serviceKey(env),
      mailKey: env.get('BREVO_API_KEY') ?? '',
      fetch: (input, init) => fetch(input, init),
      log: (line) => console.log(JSON.stringify(line)),
    }),
  )
}
