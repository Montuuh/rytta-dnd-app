import { describe, expect, it } from 'vitest'
import { hasRoom, shownToTable, standsBeside } from './beside'

describe('where the sheet stands at the side', () => {
  it('is a fight and a map, not their lists nor the rest of the campaign', () => {
    for (const path of ['combat/a1', 'combat/a1/', 'tabletop/b2'])
      expect(standsBeside(`/campaign/c/${path}`), path).toBe(true)
    for (const path of ['', 'combat', 'combat/', 'tabletop', 'party/x', 'combat/a1/table'])
      expect(standsBeside(`/campaign/c/${path}`), path).toBe(false)
    expect(standsBeside('/campaign/c/tabletop-table')).toBe(false)
    expect(standsBeside('/combat/a1')).toBe(false)
  })
  it('knows the fight that Players may be looking at', () => {
    const fight = '/campaign/c/combat/a1'
    expect(shownToTable(fight, '?view=table')).toBe(true)
    // It opens so, and the address does not say it.
    expect(shownToTable(fight, '')).toBe(true)
    expect(shownToTable(fight, '?view=console')).toBe(false)
    expect(shownToTable('/campaign/c/tabletop/b2', '')).toBe(false)
  })
  it('needs a tablet’s room, counted in the reader’s letters', () => {
    expect(hasRoom({ width: 768, height: 1024, letter: 16 })).toBe(true)
    expect(hasRoom({ width: 767, height: 1024, letter: 16 })).toBe(false)
    // A phone on its side.
    expect(hasRoom({ width: 844, height: 390, letter: 16 })).toBe(false)
    // Text at 150%: a portrait tablet has not, the same one on its side has.
    expect(hasRoom({ width: 820, height: 1180, letter: 24 })).toBe(false)
    expect(hasRoom({ width: 1180, height: 820, letter: 24 })).toBe(true)
  })
})
