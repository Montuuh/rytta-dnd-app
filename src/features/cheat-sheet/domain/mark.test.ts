import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetMarks, markOwner, readMark, writeMark } from './mark'

function storage(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries))
  return {
    get length() {
      return map.size
    },
    key: (at: number) => [...map.keys()][at] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
  }
}

describe('the mark of a device where the sheet was opened', () => {
  beforeEach(() => vi.stubGlobal('localStorage', storage()))
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the leaf and whether it stays at the side, and nothing else', () => {
    expect(readMark('olga')).toBeNull()
    writeMark('olga', { leaf: 'road' })
    expect(JSON.parse(localStorage.getItem('rytta-cheat:olga')!)).toEqual({
      v: 1,
      kept: false,
      leaf: 'road',
    })
    writeMark('olga', { kept: true })
    expect(readMark('olga')).toEqual({ v: 1, kept: true, leaf: 'road' })
    expect(readMark(null)).toBeNull()
  })
  it('opens at the first leaf when the one it holds is not offered', () => {
    localStorage.setItem('rytta-cheat:olga', '{"v":1,"leaf":"weather"}')
    expect(readMark('olga')).toEqual({ v: 1, kept: false, leaf: 'combat' })
  })
  it('counts what cannot be read as no mark', () => {
    for (const value of ['{', 'null', '7', '{"v":2,"leaf":"road"}']) {
      localStorage.setItem('rytta-cheat:olga', value)
      expect(readMark('olga')).toBeNull()
      expect(markOwner()).toBeNull()
    }
  })
  it('says whose device it is, and goes with the account', () => {
    localStorage.setItem('rytta-theme', 'parchment')
    writeMark('ilse', {})
    writeMark('olga', {})
    forgetMarks('olga')
    expect(readMark('ilse')).toBeNull()
    expect(markOwner()).toBe('olga')
    forgetMarks()
    expect(markOwner()).toBeNull()
    expect(localStorage.getItem('rytta-theme')).toBe('parchment')
  })
  it('does without storage', () => {
    vi.stubGlobal('localStorage', {
      get length(): number {
        throw new Error('blocked')
      },
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })
    expect(() => writeMark('olga', { leaf: 'road' })).not.toThrow()
    expect(readMark('olga')).toBeNull()
    expect(markOwner()).toBeNull()
    expect(() => forgetMarks()).not.toThrow()
  })
})
