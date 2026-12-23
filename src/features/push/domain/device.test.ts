import { describe, expect, it } from 'vitest'
import { appleDevice, fromBase64Url, pushReason, toBase64Url } from './device'

describe('the device of the notices', () => {
  it('knows an iPhone, an iPad that says it is a Mac, and a Mac', () => {
    const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4)', maxTouchPoints: 5 }
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
    const android = 'Mozilla/5.0 (Linux; Android 16)'
    expect(appleDevice({ ...iphone, standalone: false })).toBe('browser')
    expect(appleDevice({ ...iphone, standalone: true })).toBe('installed')
    expect(appleDevice({ userAgent: mac, maxTouchPoints: 5, standalone: false })).toBe('browser')
    expect(appleDevice({ userAgent: mac, maxTouchPoints: 0, standalone: true })).toBeNull()
    expect(appleDevice({ userAgent: android, maxTouchPoints: 5, standalone: true })).toBeNull()
  })
  it('writes keys as the server reads them, and reads them back', () => {
    const bytes = Uint8Array.from({ length: 65 }, (_, at) => (at * 37) % 256)
    const text = toBase64Url(bytes)
    expect(text).toMatch(/^[A-Za-z0-9_-]{87}$/)
    expect(fromBase64Url(text)).toEqual(bytes)
    expect(toBase64Url(new Uint8Array(16))).toHaveLength(22)
  })
  it('names what the server refuses', () => {
    expect(pushReason('Closed')).toBe('closed')
    expect(pushReason('Unknown device')).toBe('unknown')
    expect(pushReason('Invalid subscription')).toBe('subscription')
    expect(pushReason('Unsupported push service')).toBe('service')
    expect(pushReason('Forbidden')).toBe('unavailable')
  })
})
