// RYT-264 (ADR 079): the sender's identity with the push services, RFC 8292 (VAPID) with ES256 over
// WebCrypto. The pair is made by the function itself on its first run and kept in the database's
// Vault: nobody types it, copies it or sees it.

import { base64urlDecode, base64urlEncode } from './encrypt.ts'
import type { VapidKeys } from './types.ts'

const ecdsa = { name: 'ECDSA', namedCurve: 'P-256' } as const
const encoder = new TextEncoder()

/** A token lives 12 hours. The services accept up to 24. */
export const TOKEN_LIFETIME_S = 12 * 60 * 60
/** Apple asks not to renew a token more than once an hour: one is reused for this long. */
export const TOKEN_REUSE_MS = 6 * 60 * 60 * 1000
export const SUBJECT = 'https://rytta.app'

export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey(ecdsa, true, ['sign', 'verify'])
  const publicKey = base64urlEncode(
    new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)),
  )
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return { publicKey, privateJwk }
}

const text = (value: unknown, label: string): string => {
  if (typeof value !== 'string') throw new Error(label)
  return value
}

export type VapidSigner = {
  /** The `Authorization` header for a push service, `https://host` being its origin. */
  authorization(origin: string, now: number): Promise<string>
}

/**
 * A signer for one pair. It refuses a pair whose public half is not the private one's, so a damaged
 * record can never sign for another identity. Tokens are kept per origin while they are fresh.
 */
export async function createVapidSigner(keys: VapidKeys, subject = SUBJECT): Promise<VapidSigner> {
  const jwk = keys.privateJwk
  const raw = base64urlDecode(keys.publicKey)
  const x = base64urlDecode(text(jwk.x, 'bad_vapid_key'))
  const y = base64urlDecode(text(jwk.y, 'bad_vapid_key'))
  if (
    raw.length !== 65 ||
    raw[0] !== 4 ||
    x.length !== 32 ||
    y.length !== 32 ||
    base64urlEncode(raw.subarray(1, 33)) !== base64urlEncode(x) ||
    base64urlEncode(raw.subarray(33)) !== base64urlEncode(y)
  )
    throw new Error('bad_vapid_key')
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d },
    ecdsa,
    false,
    ['sign'],
  )
  const header = base64urlEncode(encoder.encode('{"typ":"JWT","alg":"ES256"}'))
  const issued = new Map<string, { at: number; line: string }>()
  return {
    async authorization(origin, now) {
      const known = issued.get(origin)
      if (known && now >= known.at && now - known.at < TOKEN_REUSE_MS) return known.line
      const claims = base64urlEncode(
        encoder.encode(
          JSON.stringify({
            aud: origin,
            exp: Math.floor(now / 1000) + TOKEN_LIFETIME_S,
            sub: subject,
          }),
        ),
      )
      const signature = new Uint8Array(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          key,
          encoder.encode(`${header}.${claims}`),
        ),
      )
      // WebCrypto gives r || s, which is what a JWT carries; no DER to convert.
      const line = `vapid t=${header}.${claims}.${base64urlEncode(signature)}, k=${keys.publicKey}`
      issued.set(origin, { at: now, line })
      return line
    },
  }
}
