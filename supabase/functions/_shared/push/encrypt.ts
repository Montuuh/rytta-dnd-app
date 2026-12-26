// RYT-264 (ADR 079): Web Push message encryption, RFC 8291 over RFC 8188 (aes128gcm), on WebCrypto
// alone. No dependency and no Deno API: the unit tests run this file in Node and check it against the
// example of RFC 8291 section 5.

const encoder = new TextEncoder()

type Bytes = Uint8Array<ArrayBuffer>

export function base64urlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

/** Throws on anything that is not unpadded base64url. */
export function base64urlDecode(text: string): Bytes {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) throw new Error('bad_base64url')
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
  const bytes = new Uint8Array(binary.length)
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at)
  return bytes
}

function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  secret: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bytes: number,
): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    bytes * 8,
  )
  return new Uint8Array(bits)
}

/** Largest record the sender writes: one record, as every push service accepts. */
export const RECORD_SIZE = 4096
const HEADER_SIZE = 16 + 4 + 1 + 65
const TAG_SIZE = 16
/** The most data a message may hold: one record minus the delimiter and the tag. */
export const MAX_PLAINTEXT = RECORD_SIZE - TAG_SIZE - 1

export type EncryptOptions = {
  /** Test seam: the 16-byte salt. */
  salt?: Uint8Array
  /** Test seam: the application server's own ephemeral pair, as a private JWK (with x, y and d). */
  ephemeral?: JsonWebKey
  /** Zero padding is added so that the plaintext and its delimiter fill a multiple of this. */
  padTo?: number
}

/**
 * The body to POST to a push endpoint. `p256dh` is the browser's public key (65 bytes, base64url) and
 * `auth` its 16-byte secret, both as `PushSubscription.toJSON()` gives them. A key that is not a point
 * of P-256, or a size that is not the right one, throws.
 */
export async function encryptPayload(
  plaintext: Uint8Array,
  subscription: { p256dh: string; auth: string },
  options: EncryptOptions = {},
): Promise<Bytes> {
  const uaPublic = base64urlDecode(subscription.p256dh)
  const authSecret = base64urlDecode(subscription.auth)
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length !== 16)
    throw new Error('bad_subscription_keys')
  const salt = options.salt
    ? new Uint8Array(options.salt)
    : crypto.getRandomValues(new Uint8Array(16))
  if (salt.length !== 16) throw new Error('bad_salt')

  const uaKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const ecdh = { name: 'ECDH', namedCurve: 'P-256' } as const
  let asPrivate: CryptoKey
  let asPublic: Bytes
  if (options.ephemeral) {
    asPrivate = await crypto.subtle.importKey('jwk', options.ephemeral, ecdh, false, ['deriveBits'])
    const { d: _secret, ...publicJwk } = options.ephemeral
    const publicKey = await crypto.subtle.importKey('jwk', publicJwk, ecdh, true, [])
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', publicKey))
  } else {
    const pair = await crypto.subtle.generateKey(ecdh, true, ['deriveBits'])
    asPrivate = pair.privateKey
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  }

  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPrivate, 256),
  )
  const keyInfo = join(encoder.encode('WebPush: info\0'), uaPublic, asPublic)
  const ikm = await hkdf(authSecret, shared, keyInfo, 32)
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12)

  // One record: the data, the delimiter 0x02 of the last record, then the padding of zeros.
  let used = plaintext.length + 1
  if (options.padTo && options.padTo > 0) used = Math.ceil(used / options.padTo) * options.padTo
  if (used > RECORD_SIZE - TAG_SIZE) throw new Error('payload_too_large')
  const record = new Uint8Array(used)
  record.set(plaintext)
  record[plaintext.length] = 2

  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, record),
  )

  const header = new Uint8Array(HEADER_SIZE)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, RECORD_SIZE)
  header[20] = 65
  header.set(asPublic, 21)
  return join(header, sealed)
}
