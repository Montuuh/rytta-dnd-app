import { expect } from 'vitest'
import { base64urlEncode } from '../../supabase/functions/_shared/push/encrypt.ts'

// RYT-264: the phone's side of Web Push, for the tests of the sender: a browser that holds a
// subscription's private key and reads what the sender encrypted (RFC 8291 section 3.4).
const encoder = new TextEncoder()

/** What a phone does with the body it receives. */
export async function decrypt(
  body: Uint8Array,
  ua: { privateKey: CryptoKey; publicKey: Uint8Array; auth: Uint8Array },
): Promise<Uint8Array> {
  const salt = body.subarray(0, 16)
  const size = new DataView(body.buffer, body.byteOffset).getUint32(16)
  const idLength = body[20]!
  const asPublic = body.subarray(21, 21 + idLength)
  const record = body.subarray(21 + idLength)
  expect(size).toBe(4096)
  const asKey = await crypto.subtle.importKey(
    'raw',
    asPublic as BufferSource,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256),
  )
  const derive = async (
    key: Uint8Array,
    keySalt: Uint8Array,
    info: Uint8Array,
    bytes: number,
  ): Promise<Uint8Array> => {
    const material = await crypto.subtle.importKey('raw', key as BufferSource, 'HKDF', false, [
      'deriveBits',
    ])
    return new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: 'HKDF',
          hash: 'SHA-256',
          salt: keySalt as BufferSource,
          info: info as BufferSource,
        },
        material,
        bytes * 8,
      ),
    )
  }
  const keyInfo = new Uint8Array([
    ...encoder.encode('WebPush: info\0'),
    ...ua.publicKey,
    ...asPublic,
  ])
  const ikm = await derive(shared, ua.auth, keyInfo, 32)
  const cek = await derive(ikm, salt, encoder.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await derive(ikm, salt, encoder.encode('Content-Encoding: nonce\0'), 12)
  const aes = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, [
    'decrypt',
  ])
  const padded = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce as BufferSource },
      aes,
      record as BufferSource,
    ),
  )
  let end = padded.length
  while (end > 0 && padded[end - 1] === 0) end--
  expect(padded[end - 1]).toBe(2)
  return padded.subarray(0, end - 1)
}

export async function browser() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const auth = crypto.getRandomValues(new Uint8Array(16))
  return {
    privateKey: pair.privateKey,
    publicKey,
    auth,
    subscription: { p256dh: base64urlEncode(publicKey), auth: base64urlEncode(auth) },
  }
}
