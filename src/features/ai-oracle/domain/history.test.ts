import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearHistory,
  historyLimit,
  markNoticeSeen,
  noticeSeen,
  questionsLeft,
  readHistory,
  saveHistory,
} from './history'

// RYT-194 (P6 A, P15 A, P16 A): the Oracle's history stays on the device, per account and campaign.
const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
})
describe('Oracle history', () => {
  beforeEach(() => localStorage.clear())

  it('keeps the last 20 turns per account and campaign, and clears them', () => {
    const turns = Array.from({ length: 25 }, (_, at) => ({
      q: `q${at}`,
      a: `a${at}`,
      cites: [],
      at,
    }))
    saveHistory('me', 'c1', turns)
    expect(readHistory('me', 'c1')).toHaveLength(historyLimit)
    expect(readHistory('me', 'c2')).toEqual([])
    expect(readHistory('other', 'c1')).toEqual([])
    clearHistory('me', 'c1')
    expect(readHistory('me', 'c1')).toEqual([])
  })

  it('ignores stored data it cannot read', () => {
    localStorage.setItem('rytta.oracle.me.c1', '{"not":"a list"}')
    expect(readHistory('me', 'c1')).toEqual([])
    localStorage.setItem(
      'rytta.oracle.me.c1',
      JSON.stringify([{ q: 'ok', a: 'yes', cites: [], at: 1 }, { q: 3 }]),
    )
    expect(readHistory('me', 'c1')).toEqual([{ q: 'ok', a: 'yes', cites: [], at: 1 }])
  })

  it('shows the notice once and the quota as questions', () => {
    expect(noticeSeen()).toBe(false)
    markNoticeSeen()
    expect(noticeSeen()).toBe(true)
    expect(questionsLeft(null)).toBeNull()
    expect(questionsLeft(2)).toBe(66)
    expect(questionsLeft(0.02)).toBe(0)
  })
})
