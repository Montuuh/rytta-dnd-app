import { describe, expect, it } from 'vitest'
import {
  allowedOrigin,
  clampSeconds,
  environmentOf,
  objectKey,
  route,
  signToken,
  verifyToken,
} from '../../workers/media-api/src/lib.ts'

// RYT-198: the media Worker's routing, keys, read links and origins.
const c = '0f5e3f0e-4a57-4b0a-9a4e-0d7b8f0e1c21'
const file = `public/${c}/${c}/${c}.webp`
const key = 'k'.repeat(40)
const other = 'o'.repeat(40)

describe('media Worker helpers', () => {
  it('routes the Storage API subset and the copy route, nothing else', () => {
    expect(route('POST', `/storage/v1/object/character-portraits/${file}`)).toEqual({
      kind: 'upload',
      bucket: 'character-portraits',
      path: file,
    })
    expect(route('DELETE', '/storage/v1/object/item-images')).toEqual({
      kind: 'remove',
      bucket: 'item-images',
    })
    expect(route('POST', '/storage/v1/object/sign/shop-images')).toEqual({
      kind: 'sign-many',
      bucket: 'shop-images',
    })
    expect(route('POST', `/storage/v1/object/sign/tabletop-media/${file}`)?.kind).toBe('sign-one')
    expect(route('GET', `/storage/v1/object/sign/tabletop-media/${file}`)?.kind).toBe('read')
    expect(route('PUT', `/admin/copy/pack-images/${file}`)?.kind).toBe('copy')
    expect(route('GET', `/storage/v1/object/avatars/${file}`)).toBeNull()
    expect(route('PUT', `/storage/v1/object/item-images/${file}`)).toBeNull()
    expect(route('GET', '/storage/v1/bucket')).toBeNull()
  })

  it('accepts only the paths the app writes and keeps PRE apart', () => {
    expect(environmentOf(file)).toBe('public')
    expect(environmentOf(file.replace('public/', 'pre/'))).toBe('pre')
    for (const bad of [
      'staging/x/y.webp',
      `public/${c}`,
      `public/../${c}/x.webp`,
      `public/${c}/A.webp`,
    ])
      expect(environmentOf(bad)).toBeNull()
    expect(objectKey('pack-images', file)).toBe(file)
    expect(objectKey('item-images', file)).toBe(`item-images/${file}`)
  })

  it('signs read links for one bucket, path and expiry only', async () => {
    const token = await signToken(key, 'item-images', file, 2000)
    expect(await verifyToken(key, 'item-images', file, token, 1999)).toBe(true)
    expect(await verifyToken(key, 'item-images', file, token, 2001)).toBe(false)
    expect(await verifyToken(other, 'item-images', file, token, 1999)).toBe(false)
    expect(await verifyToken(key, 'shop-images', file, token, 1999)).toBe(false)
    expect(await verifyToken(key, 'item-images', `${file}x`, token, 1999)).toBe(false)
    expect(await verifyToken(key, 'item-images', file, '3000.' + token.split('.')[1], 1999)).toBe(
      false,
    )
  })

  it('refuses a short signing key and malformed tokens', async () => {
    await expect(signToken('short', 'item-images', file, 2000)).rejects.toThrow()
    const token = await signToken(key, 'item-images', file, 2000)
    expect(await verifyToken('short', 'item-images', file, token, 1999)).toBe(false)
    for (const bad of [`0x7d0.${token.split('.')[1]}`, `${token}.x`, ` ${token}`])
      expect(await verifyToken(key, 'item-images', file, bad, 1999)).toBe(false)
  })

  it('bounds link lifetimes and origins', () => {
    expect(clampSeconds(5)).toBe(60)
    expect(clampSeconds(10 ** 9)).toBe(3600)
    expect(clampSeconds('x')).toBe(3600)
    expect(allowedOrigin('https://rytta.app', ['https://rytta.app'])).toBe('https://rytta.app')
    expect(allowedOrigin('http://localhost:5173', [])).toBe('http://localhost:5173')
    expect(allowedOrigin('https://evil.example', ['https://rytta.app'])).toBeNull()
    expect(allowedOrigin(null, ['https://rytta.app'])).toBeNull()
  })
})
