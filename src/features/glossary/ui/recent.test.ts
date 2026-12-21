import { beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetGlossaryRecents, pushRecent, readRecent, writeRecent } from './recent'

const memory = new Map<string, string>()
const storage = {
  get length() {
    return memory.size
  },
  key: (at: number) => [...memory.keys()][at] ?? null,
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, value),
  removeItem: (key: string) => void memory.delete(key),
}
const [ilse, tomas] = ['user-ilse', 'user-tomas']

describe('entries opened recently, by account (RYT-257)', () => {
  beforeEach(() => {
    memory.clear()
    vi.stubGlobal('window', { localStorage: storage })
  })

  it('keeps one list per account and drops the one every account shared', () => {
    memory.set('rytta-glossary-recent', '["condition.prone"]')
    expect(readRecent(ilse)).toEqual([])
    expect(memory.has('rytta-glossary-recent')).toBe(false)
    writeRecent(ilse, pushRecent(['rule.cover'], 'spell.light'))
    expect(readRecent(ilse)).toEqual(['spell.light', 'rule.cover'])
    expect(readRecent(tomas)).toEqual([])
    expect(readRecent(undefined)).toEqual([])
  })

  it('forgets every account on sign-out, or every other one when an account signs in', () => {
    writeRecent(ilse, ['a'])
    writeRecent(tomas, ['b'])
    forgetGlossaryRecents(tomas)
    expect([readRecent(ilse), readRecent(tomas)]).toEqual([[], ['b']])
    forgetGlossaryRecents()
    expect(readRecent(tomas)).toEqual([])
  })

  it('works without storage', () => {
    vi.stubGlobal('window', {
      get localStorage(): never {
        throw new Error('blocked')
      },
    })
    expect(readRecent(ilse)).toEqual([])
    expect(() => writeRecent(ilse, ['a'])).not.toThrow()
    expect(() => forgetGlossaryRecents()).not.toThrow()
  })
})
