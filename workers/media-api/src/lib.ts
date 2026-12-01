// RYT-198 (ADR 063): pure helpers of the media Worker, unit-tested from tests/unit.

export const buckets = [
  'character-portraits',
  'item-images',
  'creature-images',
  'shop-images',
  'tabletop-media',
  'pack-images',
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
  | { kind: 'remove'; bucket: Bucket }
  | { kind: 'sign-one'; bucket: Bucket; path: string }
  | { kind: 'sign-many'; bucket: Bucket }
  | { kind: 'read'; bucket: Bucket; path: string }
  | { kind: 'copy'; bucket: Bucket; path: string }

/** The subset of the Supabase Storage API the app uses, plus the one-off copy route. */
export function route(method: string, pathname: string): Route | null {
  let parts: string[]
  try {
    parts = pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return null
  }
  if (parts[0] === 'admin' && parts[1] === 'copy' && method === 'PUT') {
    const [bucket, ...rest] = parts.slice(2)
    return bucket && isBucket(bucket) && rest.length
      ? { kind: 'copy', bucket, path: rest.join('/') }
      : null
  }
  if (parts[0] !== 'storage' || parts[1] !== 'v1' || parts[2] !== 'object') return null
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
