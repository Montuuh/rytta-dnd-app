// RYT-198 (ADR 063): pure helpers of the media Worker, unit-tested from tests/unit.

export const buckets = [
  'character-portraits',
  'item-images',
  'creature-images',
  'shop-images',
  'tabletop-media',
  'pack-images',
  'chronicle-pictures',
  'shown-pictures',
] as const
export type Bucket = (typeof buckets)[number]
export const isBucket = (value: string): value is Bucket =>
  (buckets as readonly string[]).includes(value)

/** Upload limits, the same the Supabase buckets had (media.bucket_allows checks them again). */
export const limits: Record<Bucket, { bytes: number; types: readonly string[] }> = {
  'character-portraits': { bytes: 1048576, types: ['image/webp', 'image/png', 'image/jpeg'] },
  'item-images': { bytes: 1048576, types: ['image/webp', 'image/png', 'image/jpeg'] },
  'creature-images': { bytes: 1048576, types: ['image/webp', 'image/png', 'image/jpeg'] },
  'shop-images': { bytes: 1048576, types: ['image/webp', 'image/png', 'image/jpeg'] },
  // RYT-009: album pictures, 2560 px WebP within 4 MB and their 480 px thumbnails.
  'chronicle-pictures': { bytes: 4194304, types: ['image/webp', 'image/png', 'image/jpeg'] },
  // RYT-266: what the DM showed; the size of what it is copied from.
  'shown-pictures': { bytes: 4194304, types: ['image/webp', 'image/png', 'image/jpeg'] },
  'pack-images': { bytes: 2097152, types: ['image/webp', 'image/png', 'image/jpeg'] },
  'tabletop-media': {
    bytes: 20971520,
    types: [
      'image/webp',
      'image/png',
      'image/jpeg',
      'audio/mpeg',
      'audio/ogg',
      'audio/mp4',
      'audio/webm',
    ],
  },
}

export type Env = 'public' | 'pre'
const pathShape = /^(public|pre)\/[0-9a-z-]+(\/[0-9a-z.-]+){1,3}$/

/** The environment a path belongs to, or null when the path is not one the app writes. */
export function environmentOf(path: string): Env | null {
  if (path.length > 300 || !pathShape.test(path) || path.includes('..')) return null
  return path.startsWith('pre/') ? 'pre' : 'public'
}

/** Pack pictures sit in the public bucket under their own path; the rest in the private one. */
export function objectKey(bucket: Bucket, path: string) {
  return bucket === 'pack-images' ? path : `${bucket}/${path}`
}
export const isPublicBucket = (bucket: Bucket) => bucket === 'pack-images'

export type Route =
  | { kind: 'upload'; bucket: Bucket; path: string }
  | { kind: 'copy' }
  | { kind: 'remove'; bucket: Bucket }
  | { kind: 'sign-one'; bucket: Bucket; path: string }
  | { kind: 'sign-many'; bucket: Bucket }
  | { kind: 'read'; bucket: Bucket; path: string }

/** The subset of the Supabase Storage API the app uses. */
export function route(method: string, pathname: string): Route | null {
  let parts: string[]
  try {
    parts = pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return null
  }
  if (parts[0] !== 'storage' || parts[1] !== 'v1' || parts[2] !== 'object') return null
  if (parts[3] === 'copy' && parts.length === 4) return method === 'POST' ? { kind: 'copy' } : null
  const sign = parts[3] === 'sign'
  const [bucket, ...rest] = parts.slice(sign ? 4 : 3)
  if (!bucket || !isBucket(bucket)) return null
  const path = rest.join('/')
  if (sign && method === 'POST')
    return path ? { kind: 'sign-one', bucket, path } : { kind: 'sign-many', bucket }
  if (sign && method === 'GET' && path) return { kind: 'read', bucket, path }
  if (!sign && method === 'POST' && path) return { kind: 'upload', bucket, path }
  if (!sign && method === 'DELETE' && !path) return { kind: 'remove', bucket }
  return null
}

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const shownShape = new RegExp(`^(public|pre)/${uuid}/${uuid}/(full|thumb)[.](webp|jpg|png)$`)
const paintingShape = /^[0-9A-Za-z/_-]+[.]webp$/

export type CopyRequest = {
  from: { bucket: Bucket | 'paintings'; path: string }
  /** Always in `shown-pictures`. */
  to: string
  /** Where the copy goes. */
  environment: Env
}

/**
 * RYT-266: a copy only ever lands in `shown-pictures`, at a path that says nothing of what it is.
 * A PRE campaign copied from production still names production files; the reverse is refused.
 */
export function copyRequest(body: unknown): CopyRequest | null {
  const { from, to } = (body ?? {}) as { from?: unknown; to?: unknown }
  const { bucket, path } = (from ?? {}) as { bucket?: unknown; path?: unknown }
  if (typeof bucket !== 'string' || typeof path !== 'string' || typeof to !== 'string') return null
  const environment = shownShape.test(to) ? environmentOf(to) : null
  if (!environment) return null
  if (bucket === 'paintings')
    return path.length <= 300 && paintingShape.test(path)
      ? { from: { bucket, path }, to, environment }
      : null
  const source = environmentOf(path)
  if (!isBucket(bucket) || bucket === 'shown-pictures' || !source) return null
  if (source === 'pre' && environment === 'public') return null
  return { from: { bucket, path }, to, environment }
}

const encoder = new TextEncoder()
const toBase64Url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

async function hmac(secret: string, message: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return toBase64Url(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
}

/** A read link's token: `<expiry seconds>.<HMAC of bucket, path and expiry>`. */
export async function signToken(secret: string, bucket: Bucket, path: string, expires: number) {
  if (secret.length < 32) throw new Error('signing key missing')
  return `${expires}.${await hmac(secret, `${bucket}\n${path}\n${expires}`)}`
}

/** True when the token was signed for this bucket and path and has not expired. */
export async function verifyToken(
  secret: string,
  bucket: Bucket,
  path: string,
  token: string,
  now: number,
) {
  const parts = token.split('.')
  if (secret.length < 32 || parts.length !== 2 || !/^\d{1,12}$/.test(parts[0]!)) return false
  const [raw, mac] = parts as [string, string]
  const expires = Number(raw)
  if (expires < now || !/^[A-Za-z0-9_-]{43}$/.test(mac)) return false
  const expected = await hmac(secret, `${bucket}\n${path}\n${expires}`)
  if (expected.length !== mac.length) return false
  let diff = 0
  for (let i = 0; i < mac.length; i += 1) diff |= expected.charCodeAt(i) ^ mac.charCodeAt(i)
  return diff === 0
}

/** Signed links live at least a minute and at most an hour, whatever the client asks. */
export const clampSeconds = (seconds: unknown) =>
  Math.min(
    3600,
    Math.max(60, Number.isFinite(Number(seconds)) ? Math.floor(Number(seconds)) : 3600),
  )

/** Origins allowed to call the Worker from a browser. */
export function allowedOrigin(origin: string | null, production: readonly string[]) {
  if (!origin) return null
  if (production.includes(origin)) return origin
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin) ? origin : null
}
