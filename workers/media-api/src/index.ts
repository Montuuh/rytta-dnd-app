// RYT-198 (ADR 063): the media Worker. It speaks the part of the Supabase Storage API the app uses,
// asks Supabase (media_authorize / media_record / media_forget) before every read, write and
// delete, and keeps the files in R2 through bindings: no R2 key exists.
import {
  allowedOrigin,
  clampSeconds,
  copyRequest,
  environmentOf,
  isBucket,
  isPublicBucket,
  limits,
  objectKey,
  route,
  signToken,
  verifyToken,
  type Bucket,
  type CopyRequest,
  type Env as Environment,
} from './lib.ts'

type R2Object = { etag: string; size: number; httpMetadata?: { contentType?: string } }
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

/**
 * RYT-242 (ADR 067): the MCP server uploads and signs as the member with their AI app's token. The
 * database lets such a token through only with the server's key and an open call
 * (mcp.check_request), so the Worker passes those two headers on, and nothing else. A browser that
 * sends them gains nothing: the key is the server's secret and the call must be the member's own.
 */
export function mcpHeaders(request: Request): Record<string, string> {
  const key = request.headers.get('x-rytta-mcp')
  const action = request.headers.get('x-rytta-mcp-action')
  if (
    !key ||
    key.length < 32 ||
    key.length > 200 ||
    !action ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(action)
  )
    return {}
  return { 'x-rytta-mcp': key, 'x-rytta-mcp-action': action }
}

/** Calls a Supabase RPC as the signed-in person (their bearer token) or as anon. */
async function rpc<T>(
  env: Env,
  name: string,
  args: unknown,
  authorization: string | null,
  worker = false,
  forwarded: Record<string, string> = {},
) {
  try {
    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_KEY,
        Authorization: authorization ?? `Bearer ${env.SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        ...(worker ? { 'X-Media-Worker': env.WORKER_KEY } : {}),
        ...(authorization ? forwarded : {}),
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
  forwarded: Record<string, string>,
) =>
  rpc<boolean[]>(
    env,
    'media_authorize',
    { target_bucket: bucket, object_names: names, action },
    authorization,
    false,
    forwarded,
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

type Incoming = {
  bucket: Bucket
  path: string
  environment: Environment
  size: number
  type: string
  body: () => ReadableStream | Promise<ReadableStream>
}

/** Writes one new file for the person: an upload's bytes or those of a copy. */
async function keep(
  env: Env,
  file: Incoming,
  authorization: string,
  forwarded: Record<string, string>,
  cors: Record<string, string>,
) {
  const { bucket, path, environment, size, type } = file
  const target = store(env, bucket, environment)
  const key = objectKey(bucket, path)
  // Reserve the record first: the database refuses a second writer of the same path, a quota
  // or the cap before a byte reaches R2, so nothing is ever overwritten.
  const reserved = await rpc<boolean>(
    env,
    'media_record',
    { target_bucket: bucket, object_name: path, object_size: size, object_type: type },
    authorization,
    true,
    forwarded,
  )
  if (reserved !== true) return failure(403, refused, cors)
  const forget = () =>
    rpc(
      env,
      'media_forget',
      { target_bucket: bucket, object_names: [path] },
      authorization,
      true,
      forwarded,
    )
  try {
    // R2 refuses a body whose length differs from Content-Length, so the record's size holds.
    await target.put(key, await file.body(), { httpMetadata: { contentType: type } })
  } catch {
    await forget()
    return failure(500, 'Upload failed', cors)
  }
  // RYT-202: mark the record as stored. When the record is gone (the sweep forgot it while
  // the bytes were still on their way, or the file was removed meanwhile), the bytes go too.
  // When the confirmation itself fails, the file stays and the sweep confirms it later.
  const confirm = () => settle(env, [{ bucket, name: path, stored: true }])
  let settled = await confirm()
  // RYT-266: what is shown is used at once and only when confirmed, so it cannot wait an hour.
  const now = bucket === 'shown-pictures'
  if (now) settled ??= await confirm()
  if (now && !settled) await forget()
  if (settled ? settled.stored === 0 : now) {
    await target.delete(key).catch(() => null)
    return failure(500, 'Upload failed', cors)
  }
  return json({ Key: `${bucket}/${path}`, Id: crypto.randomUUID() }, 200, cors)
}

/** Where the original of a copy is. Paintings are production files for every environment. */
function original(env: Env, { bucket, path }: CopyRequest['from']) {
  if (bucket === 'paintings') return { files: env.MEDIA, key: `paintings/${path}` }
  const environment = environmentOf(path) ?? 'public'
  return { files: store(env, bucket, environment), key: objectKey(bucket, path) }
}

/**
 * RYT-266: copies a picture the caller may read into `shown-pictures`, where the database decides
 * who sees it. No byte passes through the DM's phone, and a painting's address, which is its name,
 * never reaches a Player.
 */
async function copyShown(
  env: Env,
  { from, to, environment }: CopyRequest,
  authorization: string,
  cors: Record<string, string>,
) {
  // Who may not write there learns nothing of the source, not even whether it exists.
  const writable = await authorize(env, 'shown-pictures', [to], 'write', authorization, {})
  if (writable?.[0] !== true) return failure(403, writable ? refused : 'Forbidden', cors)
  if (from.bucket !== 'paintings' && !isPublicBucket(from.bucket)) {
    const allowed = await authorize(env, from.bucket, [from.path], 'read', authorization, {})
    if (allowed?.[0] !== true) return failure(403, 'Forbidden', cors)
  }
  const { files, key } = original(env, from)
  let found: R2Object | null
  try {
    found = await files.head(key)
  } catch {
    return failure(500, 'Copy failed', cors)
  }
  if (!found) return failure(404, 'Object not found', cors)
  const type = (found.httpMetadata?.contentType ?? '').split(';')[0]!.trim()
  const limit = limits['shown-pictures']
  if (!limit.types.includes(type)) return failure(415, 'Invalid mime type', cors)
  if (!(found.size > 0 && found.size <= limit.bytes)) return failure(413, 'Payload too large', cors)
  const body = async () => {
    const object = await files.get(key)
    if (!object) throw new Error('gone')
    return object.body
  }
  return keep(
    env,
    { bucket: 'shown-pictures', path: to, environment, size: found.size, type, body },
    authorization,
    // An assistant shows nothing: its pass is not handed on, so the database refuses its token.
    {},
    cors,
  )
}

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

/**
 * RYT-009: album pictures removed more than 30 days ago, and album uploads never recorded as a
 * picture after a day, are forgotten by the database, which returns their paths; their bytes go
 * here. A file R2 fails to delete stays in R2 without a record (logged), never the other way round.
 */
export async function purge(env: Env) {
  const outcome = { expired: 0, deleted: 0, failed: 0 }
  if ((env.WORKER_KEY ?? '').length < 32) return outcome
  const expired = await rpc<unknown[]>(env, 'media_expired', { max_rows: 200 }, null, true)
  if (!Array.isArray(expired)) return outcome
  const groups = new Map<string, { bucket: Bucket; environment: Environment; keys: string[] }>()
  for (const entry of expired) {
    const { bucket, name } = (entry ?? {}) as { bucket?: unknown; name?: unknown }
    if (typeof bucket !== 'string' || !isBucket(bucket) || typeof name !== 'string') continue
    const environment = environmentOf(name)
    if (!environment) continue
    outcome.expired += 1
    const group = groups.get(`${bucket} ${environment}`) ?? { bucket, environment, keys: [] }
    group.keys.push(objectKey(bucket, name))
    groups.set(`${bucket} ${environment}`, group)
  }
  for (const { bucket, environment, keys } of groups.values()) {
    try {
      await store(env, bucket, environment).delete(keys)
      outcome.deleted += keys.length
    } catch {
      outcome.failed += keys.length
    }
  }
  return outcome
}

export default {
  async scheduled(
    _controller: unknown,
    env: Env,
    context: { waitUntil: (promise: Promise<unknown>) => void },
  ) {
    context.waitUntil(
      Promise.all([sweep(env), purge(env)]).then(([outcome, expired]) =>
        console.log(JSON.stringify({ sweep: outcome, purge: expired })),
      ),
    )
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
    const forwarded = mcpHeaders(request)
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
      const body = request.body
      return keep(
        env,
        { bucket: target.bucket, path: target.path, environment, size, type, body: () => body },
        authorization,
        forwarded,
        cors,
      )
    }

    if (target.kind === 'copy') {
      const copy = copyRequest(await request.json().catch(() => null))
      return copy
        ? copyShown(env, copy, authorization, cors)
        : failure(400, 'Invalid request', cors)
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
          forwarded,
        )) ?? []
      for (const environment of ['public', 'pre'] as const) {
        const keys = gone
          .filter((name) => environmentOf(name) === environment)
          .map((name) => objectKey(target.bucket, name))
        if (keys.length) await store(env, target.bucket, environment).delete(keys)
      }
      return json(
        gone.map((name) => ({ name, bucket_id: target.bucket })),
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
    const allowed = await authorize(env, target.bucket, names, 'read', authorization, forwarded)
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
