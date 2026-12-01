// RYT-198 (ADR 063): the media Worker. It speaks the part of the Supabase Storage API the app uses,
// asks Supabase (media_authorize / media_record / media_forget) before every read, write and
// delete, and keeps the files in R2 through bindings: no R2 key exists.
import {
  allowedOrigin,
  clampSeconds,
  environmentOf,
  isBucket,
  isPublicBucket,
  limits,
  objectKey,
  route,
  signToken,
  verifyToken,
  type Bucket,
  type Env as Environment,
} from './lib.ts'

type R2Object = { etag: string; size: number }
type R2 = {
  put: (
    key: string,
    body: ReadableStream | ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string } },
  ) => Promise<R2Object | null>
  head: (key: string) => Promise<R2Object | null>
  get: (key: string) => Promise<
    | (R2Object & {
        body: ReadableStream
        httpEtag: string
        httpMetadata?: { contentType?: string }
      })
    | null
  >
  delete: (keys: string | string[]) => Promise<void>
}

export type Env = {
  MEDIA: R2
  MEDIA_PRE: R2
  PRIVATE: R2
  PRIVATE_PRE: R2
  SUPABASE_URL: string
  SUPABASE_KEY: string
  /** Random key for read links. */
  SIGNING_KEY: string
  /** Random key whose SHA-256 sits in media.worker_keys: only the Worker records and forgets. */
  WORKER_KEY: string
  ORIGINS: string
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
const failure = (status: number, message: string, headers: Record<string, string>) =>
  json({ statusCode: String(status), error: message, message }, status, headers)
const refused = 'new row violates row-level security policy'

function store(env: Env, bucket: Bucket, environment: Environment) {
  if (isPublicBucket(bucket)) return environment === 'pre' ? env.MEDIA_PRE : env.MEDIA
  return environment === 'pre' ? env.PRIVATE_PRE : env.PRIVATE
}

/** Calls a Supabase RPC as the signed-in person (their bearer token) or as anon. */
async function rpc<T>(
  env: Env,
  name: string,
  args: unknown,
  authorization: string | null,
  worker = false,
) {
  try {
    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_KEY,
        Authorization: authorization ?? `Bearer ${env.SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        ...(worker ? { 'X-Media-Worker': env.WORKER_KEY } : {}),
      },
      body: JSON.stringify(args),
    })
    if (!response.ok) return null
    return (await response.json()) as T
  } catch {
    return null
  }
}

const authorize = (
  env: Env,
  bucket: Bucket,
  names: string[],
  action: 'read' | 'write' | 'delete',
  authorization: string,
) =>
  rpc<boolean[]>(
    env,
    'media_authorize',
    { target_bucket: bucket, object_names: names, action },
    authorization,
  )

type Settlement = { bucket: string; name: string; stored: boolean }
/** A sweep that finds more missing files than this, and most of its batch, forgets nothing. */
export const sweepHoldAbove = 10

/** Worker-only RPC (no person's session): marks records seen in R2, forgets old unseen ones. */
const settle = (env: Env, entries: Settlement[]) =>
  rpc<{ stored: number; forgotten: { bucket: string; name: string }[] }>(
    env,
    'media_settle',
    { entries },
    null,
    true,
  )

/**
 * RYT-202: the hourly sweep. Reservations older than an hour that were never confirmed are looked
 * up in R2: found ones are confirmed, missing ones forgotten, which frees their path and quota.
 * Anything R2 cannot answer for stays as it is until the next run.
 */
export async function sweep(env: Env) {
  const outcome = { checked: 0, stored: 0, forgotten: 0, held: 0 }
  if ((env.WORKER_KEY ?? '').length < 32) return outcome
  const pending = await rpc<unknown[]>(env, 'media_unsettled', { max_rows: 100 }, null, true)
  if (!Array.isArray(pending)) return outcome
  const seen = await Promise.all(
    pending.map(async (entry): Promise<Settlement | null> => {
      const { bucket, name } = (entry ?? {}) as { bucket?: unknown; name?: unknown }
      if (typeof bucket !== 'string' || !isBucket(bucket) || typeof name !== 'string') return null
      const environment = environmentOf(name)
      if (!environment) return null
      try {
        const head = await store(env, bucket, environment).head(objectKey(bucket, name))
        return { bucket, name, stored: head !== null }
      } catch {
        return null
      }
    }),
  )
  let entries = seen.filter((entry): entry is Settlement => entry !== null)
  outcome.checked = entries.length
  // Circuit breaker: when most of a large batch looks missing, a binding or bucket is more likely
  // wrong than that many uploads failed. Mark what was found, forget nothing, log the batch.
  const missing = entries.filter((entry) => !entry.stored).length
  if (missing > sweepHoldAbove && missing * 2 > entries.length) {
    outcome.held = missing
    entries = entries.filter((entry) => entry.stored)
  }
  if (!entries.length) return outcome
  const result = await settle(env, entries)
  outcome.stored = result?.stored ?? 0
  outcome.forgotten = result?.forgotten?.length ?? 0
  return outcome
}

export default {
  async scheduled(
    _controller: unknown,
    env: Env,
    context: { waitUntil: (promise: Promise<unknown>) => void },
  ) {
    context.waitUntil(sweep(env).then((outcome) => console.log(JSON.stringify({ sweep: outcome }))))
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = allowedOrigin(
      request.headers.get('Origin'),
      env.ORIGINS.split(',').map((value) => value.trim()),
    )
    const cors: Record<string, string> = origin
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Headers':
            'authorization, apikey, content-type, x-client-info, x-upsert, cache-control',
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Access-Control-Max-Age': '86400',
          Vary: 'Origin',
        }
      : { Vary: 'Origin' }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    // Fail closed when a key is missing: no forgeable links, no records.
    if ((env.SIGNING_KEY ?? '').length < 32 || (env.WORKER_KEY ?? '').length < 32)
      return failure(503, 'Unavailable', cors)
    const url = new URL(request.url)
    const target = route(request.method, url.pathname)
    if (!target) return failure(404, 'Not found', cors)
    const authorization = request.headers.get('Authorization')
    const now = Math.floor(Date.now() / 1000)

    if (target.kind === 'read') {
      const environment = environmentOf(target.path)
      const token = url.searchParams.get('token') ?? ''
      if (
        !environment ||
        !(await verifyToken(env.SIGNING_KEY, target.bucket, target.path, token, now))
      )
        return failure(400, 'Invalid signature', cors)
      const object = await store(env, target.bucket, environment).get(
        objectKey(target.bucket, target.path),
      )
      if (!object) return failure(404, 'Object not found', cors)
      const expires = Number(token.split('.')[0])
      return new Response(object.body, {
        headers: {
          ...cors,
          'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
          'Content-Length': String(object.size),
          ETag: object.httpEtag,
          'Cache-Control': `private, max-age=${Math.max(0, Math.min(expires - now, 3600))}`,
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    if (target.kind === 'copy') {
      // The one-off copy of a Supabase bucket object: valid ticket, object held by Storage, not
      // yet recorded in R2, and never over an existing R2 object.
      const ticket = request.headers.get('X-Copy-Ticket') ?? ''
      const environment = environmentOf(target.path)
      const type = request.headers.get('Content-Type') ?? ''
      const size = Number(request.headers.get('Content-Length'))
      const limit = limits[target.bucket]
      if (!environment || ticket.length < 32) return failure(403, 'Forbidden', cors)
      if (!request.body || !limit.types.includes(type) || !(size > 0 && size <= limit.bytes))
        return failure(400, 'Invalid object', cors)
      const ok = await rpc<boolean>(
        env,
        'media_copy_ticket_ok',
        { ticket, target_bucket: target.bucket, object_name: target.path },
        null,
      )
      if (ok !== true) return failure(403, 'Forbidden', cors)
      const bucket = store(env, target.bucket, environment)
      const key = objectKey(target.bucket, target.path)
      const existing = await bucket.head(key)
      if (existing)
        return json({ Key: `${target.bucket}/${target.path}`, etag: existing.etag }, 200, cors)
      const stored = await bucket.put(key, request.body, { httpMetadata: { contentType: type } })
      return json({ Key: `${target.bucket}/${target.path}`, etag: stored?.etag ?? null }, 200, cors)
    }

    if (!authorization?.startsWith('Bearer ')) return failure(401, 'Unauthorized', cors)

    if (target.kind === 'upload') {
      const environment = environmentOf(target.path)
      const type = (request.headers.get('Content-Type') ?? '').split(';')[0]!.trim()
      const size = Number(request.headers.get('Content-Length'))
      const limit = limits[target.bucket]
      if (!environment || !request.body) return failure(400, 'Invalid path', cors)
      if (!limit.types.includes(type)) return failure(415, 'Invalid mime type', cors)
      if (!(Number.isInteger(size) && size > 0 && size <= limit.bytes))
        return failure(413, 'Payload too large', cors)
      // Reserve the record first: the database refuses a second writer of the same path, a quota
      // or the cap before a byte reaches R2, so nothing is ever overwritten.
      const reserved = await rpc<boolean>(
        env,
        'media_record',
        {
          target_bucket: target.bucket,
          object_name: target.path,
          object_size: size,
          object_type: type,
        },
        authorization,
        true,
      )
      if (reserved !== true) return failure(403, refused, cors)
      try {
        // R2 refuses a body whose length differs from Content-Length, so the record's size holds.
        await store(env, target.bucket, environment).put(
          objectKey(target.bucket, target.path),
          request.body,
          { httpMetadata: { contentType: type } },
        )
      } catch {
        await rpc(
          env,
          'media_forget',
          { target_bucket: target.bucket, object_names: [target.path] },
          authorization,
          true,
        )
        return failure(500, 'Upload failed', cors)
      }
      // RYT-202: mark the record as stored. When the record is gone (the sweep forgot it while
      // the bytes were still on their way, or the file was removed meanwhile), the bytes go too.
      // When the confirmation itself fails, the file stays and the sweep confirms it later.
      const settled = await settle(env, [
        { bucket: target.bucket, name: target.path, stored: true },
      ])
      if (settled && settled.stored === 0) {
        await store(env, target.bucket, environment)
          .delete(objectKey(target.bucket, target.path))
          .catch(() => null)
        return failure(500, 'Upload failed', cors)
      }
      return json({ Key: `${target.bucket}/${target.path}`, Id: crypto.randomUUID() }, 200, cors)
    }

    if (target.kind === 'remove') {
      const body = (await request.json().catch(() => null)) as { prefixes?: unknown } | null
      const names = Array.isArray(body?.prefixes)
        ? body.prefixes.filter(
            (name): name is string => typeof name === 'string' && environmentOf(name) !== null,
          )
        : []
      if (!names.length || names.length > 200) return failure(400, 'Invalid request', cors)
      const gone =
        (await rpc<string[]>(
          env,
          'media_forget',
          { target_bucket: target.bucket, object_names: names },
          authorization,
          true,
        )) ?? []
      for (const environment of ['public', 'pre'] as const) {
        const keys = gone
          .filter((name) => environmentOf(name) === environment)
          .map((name) => objectKey(target.bucket, name))
        if (keys.length) await store(env, target.bucket, environment).delete(keys)
      }
      // Until the cut-over empties Storage, a file may still live there: Storage applies its own
      // policies to the person's token.
      const rest = names.filter((name) => !gone.includes(name))
      let legacy: { name: string }[] = []
      if (rest.length) {
        const response = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${target.bucket}`, {
          method: 'DELETE',
          headers: {
            apikey: env.SUPABASE_KEY,
            Authorization: authorization,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ prefixes: rest }),
        }).catch(() => null)
        if (response?.ok)
          legacy = ((await response.json().catch(() => [])) as { name: string }[]) ?? []
      }
      return json(
        [...gone.map((name) => ({ name, bucket_id: target.bucket })), ...legacy],
        200,
        cors,
      )
    }

    // Signing: one path or a batch, each checked with the read rule.
    const body = (await request.json().catch(() => null)) as {
      expiresIn?: unknown
      paths?: unknown
    } | null
    const expires = now + clampSeconds(body?.expiresIn)
    const names =
      target.kind === 'sign-one'
        ? [target.path]
        : Array.isArray(body?.paths)
          ? body.paths.filter((name): name is string => typeof name === 'string')
          : []
    if (!names.length || names.length > 200) return failure(400, 'Invalid request', cors)
    const valid = names.map((name) => environmentOf(name) !== null)
    const allowed = await authorize(env, target.bucket, names, 'read', authorization)
    if (!allowed) return failure(403, 'Forbidden', cors)
    const signed = await Promise.all(
      names.map(async (name, index) =>
        valid[index] && allowed[index]
          ? {
              error: null,
              path: name,
              signedURL: `/object/sign/${target.bucket}/${name}?token=${await signToken(env.SIGNING_KEY, target.bucket, name, expires)}`,
            }
          : {
              error: 'Either the object does not exist or you do not have access to it',
              path: name,
              signedURL: null,
            },
      ),
    )
    if (target.kind === 'sign-one') {
      const [only] = signed
      return only?.signedURL
        ? json({ signedURL: only.signedURL }, 200, cors)
        : failure(400, 'Object not found', cors)
    }
    return json(signed, 200, cors)
  },
}
