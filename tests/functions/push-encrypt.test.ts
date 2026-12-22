import { createPublicKey, createVerify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  MAX_PLAINTEXT,
  base64urlDecode,
  base64urlEncode,
  encryptPayload,
} from '../../supabase/functions/_shared/push/encrypt.ts'
import {
  SUBJECT,
  TOKEN_LIFETIME_S,
  TOKEN_REUSE_MS,
  createVapidSigner,
  generateVapidKeys,
} from '../../supabase/functions/_shared/push/vapid.ts'
import { browser, decrypt } from './push-support.ts'

// RYT-264 (ADR 079): message encryption (RFC 8291) and the sender's VAPID signature (RFC 8292), both on
// WebCrypto. The example of RFC 8291 section 5 is the proof that the bytes are the standard's.
const decoder = new TextDecoder()
const encoder = new TextEncoder()

const rfc = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPublic:
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}

function privateJwk(privateKey: string, publicKey: string): JsonWebKey {
  const raw = base64urlDecode(publicKey)
  return {
    kty: 'EC',
    crv: 'P-256',
    x: base64urlEncode(raw.subarray(1, 33)),
    y: base64urlEncode(raw.subarray(33)),
    d: privateKey,
  }
}

describe('message encryption (RFC 8291, aes128gcm)', () => {
  it('gives, byte for byte, the body of the example in section 5', async () => {
    const body = await encryptPayload(
      encoder.encode(rfc.plaintext),
      { p256dh: rfc.uaPublic, auth: rfc.auth },
      { salt: base64urlDecode(rfc.salt), ephemeral: privateJwk(rfc.asPrivate, rfc.asPublic) },
    )
    expect(body.length).toBe(144)
    expect(base64urlEncode(body)).toBe(rfc.body)
  })

  it('is read by the browser that holds the private key (the example, decrypted)', async () => {
    const body = base64urlDecode(rfc.body)
    const key = await crypto.subtle.importKey(
      'jwk',
      privateJwk(rfc.uaPrivate, rfc.uaPublic),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    )
    const text = await decrypt(body, {
      privateKey: key,
      publicKey: base64urlDecode(rfc.uaPublic),
      auth: base64urlDecode(rfc.auth),
    })
    expect(decoder.decode(text)).toBe(rfc.plaintext)
  })

  it('round-trips with a fresh salt and a fresh key each time, with accents and padding', async () => {
    const ua = await browser()
    const text = JSON.stringify({ title: 'Te toca, Bruña', body: 'La Puerta de Sal · 🎲' })
    const first = await encryptPayload(encoder.encode(text), ua.subscription, { padTo: 128 })
    const second = await encryptPayload(encoder.encode(text), ua.subscription, { padTo: 128 })
    expect(first.length).toBe(86 + 128 + 16)
    expect(base64urlEncode(first)).not.toBe(base64urlEncode(second))
    expect(first.subarray(0, 16)).not.toEqual(second.subarray(0, 16))
    expect(decoder.decode(await decrypt(first, ua))).toBe(text)
    expect(decoder.decode(await decrypt(second, ua))).toBe(text)
  })

  it('does not open for another browser', async () => {
    const ua = await browser()
    const other = await browser()
    const body = await encryptPayload(encoder.encode('secret'), ua.subscription)
    await expect(decrypt(body, other)).rejects.toThrow()
  })

  it('refuses keys that are not a P-256 point, the wrong size, or a payload too large', async () => {
    const ua = await browser()
    const bad = (p256dh: string, auth: string) =>
      expect(encryptPayload(encoder.encode('x'), { p256dh, auth })).rejects.toThrow()
    await bad(ua.subscription.p256dh.slice(0, 80), ua.subscription.auth)
    await bad(ua.subscription.p256dh, ua.subscription.auth.slice(0, 20))
    await bad(ua.subscription.p256dh, 'not base64url!')
    // A 65-byte value that is no point of the curve
    await bad(base64urlEncode(new Uint8Array([4, ...new Array(64).fill(1)])), ua.subscription.auth)
    await expect(
      encryptPayload(new Uint8Array(MAX_PLAINTEXT + 1), ua.subscription),
    ).rejects.toThrow('payload_too_large')
    await expect(
      encryptPayload(new Uint8Array(MAX_PLAINTEXT), ua.subscription),
    ).resolves.toHaveLength(4096 + 86)
  })
})

describe('VAPID (RFC 8292, ES256)', () => {
  const now = Date.UTC(2026, 11, 22, 12, 0, 0)
  const parse = (line: string) => {
    const match = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(line)
    expect(match, line).not.toBeNull()
    const [, header, claims, signature, key] = match!
    return {
      header: JSON.parse(decoder.decode(base64urlDecode(header!))) as Record<string, unknown>,
      claims: JSON.parse(decoder.decode(base64urlDecode(claims!))) as Record<string, unknown>,
      signed: `${header}.${claims}`,
      signature: base64urlDecode(signature!),
      key: key!,
    }
  }

  it('makes a pair whose public half is the 87-character point and signs what the public key verifies', async () => {
    const keys = await generateVapidKeys()
    expect(keys.publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/)
    expect(keys.privateJwk).toMatchObject({ kty: 'EC', crv: 'P-256' })
    const signer = await createVapidSigner(keys)
    const token = parse(await signer.authorization('https://fcm.googleapis.com', now))
    expect(token.header).toEqual({ typ: 'JWT', alg: 'ES256' })
    expect(token.claims).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: Math.floor(now / 1000) + TOKEN_LIFETIME_S,
      sub: SUBJECT,
    })
    expect(token.key).toBe(keys.publicKey)
    expect(token.signature).toHaveLength(64)

    // Verified outside WebCrypto, with Node's own crypto and only the public key
    const raw = base64urlDecode(keys.publicKey)
    const verifier = createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: base64urlEncode(raw.subarray(1, 33)),
        y: base64urlEncode(raw.subarray(33)),
      },
      format: 'jwk',
    })
    const ok = createVerify('SHA256')
      .update(token.signed)
      .verify({ key: verifier, dsaEncoding: 'ieee-p1363' }, token.signature)
    expect(ok).toBe(true)
    const tampered = createVerify('SHA256')
      .update(`${token.signed}x`)
      .verify({ key: verifier, dsaEncoding: 'ieee-p1363' }, token.signature)
    expect(tampered).toBe(false)
  })

  it('keeps a token per origin for hours, and makes a new one after that', async () => {
    const signer = await createVapidSigner(await generateVapidKeys())
    const first = await signer.authorization('https://web.push.apple.com', now)
    expect(await signer.authorization('https://web.push.apple.com', now + 60_000)).toBe(first)
    const other = await signer.authorization('https://fcm.googleapis.com', now + 60_000)
    expect(parse(other).claims.aud).toBe('https://fcm.googleapis.com')
    const later = await signer.authorization('https://web.push.apple.com', now + TOKEN_REUSE_MS + 1)
    expect(later).not.toBe(first)
    expect(parse(later).claims.exp).toBe(
      Math.floor((now + TOKEN_REUSE_MS + 1) / 1000) + TOKEN_LIFETIME_S,
    )
  })

  it('refuses a stored pair whose halves do not belong together or are damaged', async () => {
    const one = await generateVapidKeys()
    const two = await generateVapidKeys()
    await expect(
      createVapidSigner({ publicKey: two.publicKey, privateJwk: one.privateJwk }),
    ).rejects.toThrow()
    await expect(
      createVapidSigner({ publicKey: one.publicKey, privateJwk: { kty: 'EC' } }),
    ).rejects.toThrow()
    await expect(
      createVapidSigner({ publicKey: 'short', privateJwk: one.privateJwk }),
    ).rejects.toThrow()
    const { d: _d, ...withoutSecret } = one.privateJwk
    await expect(
      createVapidSigner({ publicKey: one.publicKey, privateJwk: withoutSecret }),
    ).rejects.toThrow()
  })
})
