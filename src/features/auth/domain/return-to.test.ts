import { afterEach, describe, expect, it, vi } from 'vitest'
import { rememberJoinReturn, rememberReturnTo, takeReturnTo } from './return-to'

function store() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
}
function stubStorage() {
  vi.stubGlobal('sessionStorage', store())
  vi.stubGlobal('localStorage', store())
}

describe('return to the deep link after sign-in', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('hands the remembered route back once', () => {
    stubStorage()
    rememberReturnTo('/campaign/abc/inventory?tab=gear')
    expect(takeReturnTo()).toBe('/campaign/abc/inventory?tab=gear')
    expect(takeReturnTo()).toBeNull()
  })

  it('ignores the home screen and anything that is not a plain in-app route', () => {
    stubStorage()
    for (const route of ['', '/', '//evil.example', 'https://evil.example', '/a<b>']) {
      rememberReturnTo(route)
      expect(takeReturnTo()).toBeNull()
    }
  })
})

describe('the table link outlives the tab', () => {
  afterEach(() => vi.unstubAllGlobals())
  const hour = 60 * 60 * 1000

  it('returns to the join route from a tab that has no session storage', () => {
    stubStorage()
    rememberJoinReturn('/unirse/K7M2QX', 1_000)
    // The confirmation email opens a new tab: its sessionStorage is empty.
    vi.stubGlobal('sessionStorage', store())
    expect(takeReturnTo(1_000 + hour)).toBe('/unirse/K7M2QX')
    expect(takeReturnTo(1_000 + hour)).toBeNull()
  })

  it('accepts the code entry route too', () => {
    stubStorage()
    rememberJoinReturn('/unirse', 0)
    expect(takeReturnTo(1)).toBe('/unirse')
  })

  it('forgets the route after 24 hours', () => {
    stubStorage()
    rememberJoinReturn('/unirse/K7M2QX', 0)
    expect(takeReturnTo(24 * hour + 1)).toBeNull()
    rememberJoinReturn('/unirse/K7M2QX', 0)
    expect(takeReturnTo(24 * hour)).toBe('/unirse/K7M2QX')
  })

  it('keeps only join routes', () => {
    stubStorage()
    for (const route of [
      '/campaign/abc',
      '/unirsefoo',
      '/',
      '',
      '//unirse/x',
      'https://evil.example/unirse/x',
      '/unirse/<x>',
    ]) {
      rememberJoinReturn(route, 0)
      expect(takeReturnTo(1)).toBeNull()
    }
  })

  it('prefers the tab route and clears the durable one so it returns once', () => {
    stubStorage()
    rememberJoinReturn('/unirse/K7M2QX', 0)
    rememberReturnTo('/unirse/K7M2QX?x=1')
    expect(takeReturnTo(1)).toBe('/unirse/K7M2QX?x=1')
    expect(takeReturnTo(1)).toBeNull()
  })

  it('ignores a damaged or foreign stored value', () => {
    stubStorage()
    for (const raw of ['not json', '{}', '{"route":"/unirse/A","at":"x"}', 'null', '"/unirse/A"']) {
      localStorage.setItem('rytta-join-return', raw)
      expect(takeReturnTo(1)).toBeNull()
    }
    localStorage.setItem(
      'rytta-join-return',
      JSON.stringify({ route: 'https://evil.example', at: 0 }),
    )
    expect(takeReturnTo(1)).toBeNull()
  })

  it('does nothing when storage is unavailable', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    vi.stubGlobal('sessionStorage', blocked)
    vi.stubGlobal('localStorage', blocked)
    expect(() => rememberJoinReturn('/unirse/K7M2QX')).not.toThrow()
    expect(takeReturnTo()).toBeNull()
  })
})
