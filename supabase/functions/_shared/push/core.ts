// RYT-264 (ADR 079): the sender, with no Deno and no network of its own: the database, the clock and
// `fetch` come in as `deps`, so the unit tests run every case in Node with a false push service.
//
// Rules this file keeps, each with its test:
// - An address is checked against the allow-list again right before every request. The request
//   follows no redirect, reads no body and is cut after five seconds.
// - Nothing an error carries ever leaves: a failure becomes an outcome, and the only line logged is
//   five counts.
// - One address that is slow or failing never holds back the others.

import { encryptPayload } from './encrypt.ts'
import { buildMessage, encodeMessage, topicFor } from './message.ts'
import type { Claimed, Outcome, PushMessage, SenderDeps, Settlement, VapidKeys } from './types.ts'
import { createVapidSigner, generateVapidKeys, type VapidSigner } from './vapid.ts'

const HOSTS =
  '(fcm\\.googleapis\\.com|updates\\.push\\.services\\.mozilla\\.com|([a-z0-9-]+\\.)+push\\.apple\\.com|([a-z0-9-]+\\.)+notify\\.windows\\.com)'
// Same text as the CHECK of private.push_devices.endpoint: nothing the table refuses is sent to.
const ENDPOINT = new RegExp(`^https://${HOSTS}/[A-Za-z0-9._~:/?=&%+-]+$`)
const HOST = new RegExp(`^${HOSTS}$`)

/**
 * The parsed address when it is https, with no port, user or fragment, on exactly one of the four push
 * services' hosts; null for anything else, an address inside a private network included.
 */
export function allowedEndpoint(endpoint: unknown): URL | null {
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !ENDPOINT.test(endpoint))
    return null
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return null
  return HOST.test(url.hostname) ? url : null
}

/** A push service that does not answer in this time is tried again later. */
export const SEND_TIMEOUT_MS = 5_000
/** Addresses in flight at once. */
export const CONCURRENCY = 10
/** After this the run stops claiming: the free plan allows 150 s of wall clock. */
export const RUN_LIMIT_MS = 100_000
/** Encrypting and signing is CPU, and the free plan allows 2 s: the next minute continues. */
export const MAX_ROWS_PER_RUN = 200
const MAX_RETRY_AFTER_S = 86_400
const MAX_TTL_S = 2_419_200

export function classify(status: number): Outcome {
  if (status >= 200 && status < 300) return 'sent'
  if (status === 404 || status === 410) return 'gone'
  if (status === 401 || status === 403) return 'refused'
  if (status === 429 || status >= 500) return 'retry'
  // 3xx is never followed, and any other 4xx says the request itself was wrong.
  return 'bad'
}

/** Seconds from a `Retry-After` header, a number of seconds or a date; undefined when unreadable. */
export function retryAfterSeconds(header: string | null, now: number): number | undefined {
  if (!header) return undefined
  const text = header.trim()
  const seconds = /^\d{1,9}$/.test(text) ? Number(text) : (Date.parse(text) - now) / 1000
  if (!Number.isFinite(seconds)) return undefined
  return Math.min(MAX_RETRY_AFTER_S, Math.max(0, Math.ceil(seconds)))
}

const signers = new Map<string, { d: unknown; signer: Promise<VapidSigner> }>()

async function signerFor(keys: VapidKeys): Promise<VapidSigner> {
  const known = signers.get(keys.publicKey)
  if (known && known.d === keys.privateJwk.d) return known.signer
  if (signers.size > 4) signers.clear()
  const signer = createVapidSigner(keys)
  signers.set(keys.publicKey, { d: keys.privateJwk.d, signer })
  signer.catch(() => signers.delete(keys.publicKey))
  return signer
}

async function sendOne(deps: SenderDeps, signer: VapidSigner, row: Claimed): Promise<Settlement> {
  const id = row.id
  try {
    // Checked here, with the row in hand: the table's CHECK is the first lock, this is the second.
    const url = allowedEndpoint(row.endpoint)
    if (!url) return { id, outcome: 'bad' }
    // What cannot be written is the database's fault, never the device's: `refused` drops the row and
    // does not count towards deleting the device. `bad` is for what the browser's own keys say.
    const ttl = Math.floor(Number(row.ttl))
    if (!(ttl > 0)) return { id, outcome: 'refused' }
    let message: PushMessage
    let plain: Uint8Array
    try {
      message = buildMessage(row, deps.now())
      plain = encodeMessage(message)
    } catch {
      return { id, outcome: 'refused' }
    }

    let body: Uint8Array
    let topic: string
    try {
      body = await encryptPayload(plain, row, { padTo: 128 })
      topic = await topicFor(message.tag, row.endpoint)
    } catch {
      return { id, outcome: 'bad' }
    }
    // The table is waiting for that phone now: a sleeping one is woken.
    const urgency = row.kind === 'turn' || row.kind === 'shown' ? 'high' : 'normal'
    const authorization = await signer.authorization(url.origin, deps.now())

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS)
    try {
      const response = await deps.fetch(row.endpoint, {
        method: 'POST',
        headers: {
          Authorization: authorization,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: String(Math.min(ttl, MAX_TTL_S)),
          Urgency: urgency,
          Topic: topic,
        },
        body: body as BodyInit,
        redirect: 'manual',
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
      })
      const outcome = classify(response.status)
      const retryAfter =
        outcome === 'retry'
          ? retryAfterSeconds(response.headers.get('retry-after'), deps.now())
          : undefined
      // The answer's body is never read: a push service has nothing for us in it.
      await response.body?.cancel().catch(() => {})
      return retryAfter === undefined ? { id, outcome } : { id, outcome, retryAfter }
    } finally {
      clearTimeout(timer)
    }
  } catch {
    // A network error, a timeout or a fault of ours: later. The error is not looked at: its text
    // may hold the address.
    return { id, outcome: 'retry' }
  }
}

async function sendAll(deps: SenderDeps, keys: VapidKeys, rows: Claimed[]): Promise<Settlement[]> {
  let signer: VapidSigner
  try {
    signer = await signerFor(keys)
  } catch {
    // The pair is ours: nobody's subscription is at fault.
    return rows.map((row) => ({ id: row.id, outcome: 'retry' as const }))
  }
  const results: Settlement[] = new Array(rows.length)
  let next = 0
  const worker = async () => {
    while (next < rows.length) {
      const at = next++
      results[at] = await sendOne(deps, signer, rows[at]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, worker))
  return results
}

const isKeys = (value: unknown): value is VapidKeys => {
  if (!value || typeof value !== 'object') return false
  const { publicKey, privateJwk } = value as Partial<VapidKeys>
  return (
    typeof publicKey === 'string' &&
    /^[A-Za-z0-9_-]{87}$/.test(publicKey) &&
    !!privateJwk &&
    typeof privateJwk === 'object' &&
    typeof privateJwk.d === 'string' &&
    typeof privateJwk.x === 'string' &&
    typeof privateJwk.y === 'string'
  )
}

/** The stored pair, or a new one: the first writer wins, so the answer of `store` is the one used. */
async function ensureKeys(deps: SenderDeps): Promise<VapidKeys | null> {
  const known = await deps.keys()
  if (isKeys(known)) return known
  const stored = await deps.store(await generateVapidKeys())
  return isKeys(stored) ? stored : null
}

type Totals = { sent: number; gone: number; retry: number; refused: number; bad: number }

async function work(deps: SenderDeps, first: Claimed[]): Promise<void> {
  const totals: Totals = { sent: 0, gone: 0, retry: 0, refused: 0, bad: 0 }
  const started = deps.now()
  let processed = 0
  try {
    let keys: VapidKeys | null = null
    try {
      keys = await ensureKeys(deps)
    } catch {
      keys = null
    }
    let rows = first
    while (rows.length > 0) {
      const results = keys
        ? await sendAll(deps, keys, rows)
        : rows.map((row): Settlement => ({ id: row.id, outcome: 'retry' }))
      for (const result of results) totals[result.outcome]++
      processed += rows.length
      await deps.settle(results)
      if (!keys || processed >= MAX_ROWS_PER_RUN || deps.now() - started >= RUN_LIMIT_MS) break
      rows = (await deps.claim()) ?? []
    }
  } catch {
    // A database that cannot be reached: what was leased comes back after its lease.
  }
  if (totals.sent + totals.gone + totals.retry + totals.refused + totals.bad > 0) deps.log(totals)
}

export type Started = { status: 'unauthorized' } | { status: 'accepted'; done: Promise<void> }

/**
 * Asks the database for the first batch, which is also how the wake token is checked, and answers at
 * once; `done` is the rest of the run and never rejects. A database that cannot be reached throws a
 * message of ours, never the one it gave.
 */
export async function startSender(deps: SenderDeps): Promise<Started> {
  let first: Claimed[] | null
  try {
    first = await deps.claim()
  } catch {
    throw new Error('sender_unavailable')
  }
  if (first === null) return { status: 'unauthorized' }
  return { status: 'accepted', done: work(deps, Array.isArray(first) ? first : []) }
}

/** One whole run, for the tests and for a caller that has nothing to answer first. */
export async function runSender(deps: SenderDeps): Promise<void> {
  const started = await startSender(deps)
  if (started.status === 'accepted') await started.done
}
