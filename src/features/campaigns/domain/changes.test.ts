import { describe, expect, it } from 'vitest'
import { changedParts, changeParts, reads, stampsSchema, type Stamps } from './changes'

const at = (stamp: string, age = 600) => ({ stamp, age })

describe('the parts to read again', () => {
  const before: Stamps = { vitals: at('3@10'), things: at('1@5') }
  it('are those with another stamp, new ones included', () => {
    expect(changedParts(before, before, 0)).toEqual([])
    expect(changedParts(before, { ...before, vitals: at('4@12') }, 0)).toEqual(['vitals'])
    expect(changedParts(before, { ...before, purses: at('1@12') }, 0)).toEqual(['purses'])
    // One that began before the last and ended after it: only the count tells.
    expect(changedParts(before, { ...before, vitals: at('4@10') }, 0)).toEqual(['vitals'])
  })
  it('are also those that were forgotten, but not the ones of a later version', () => {
    expect(changedParts(before, { things: at('1@5') }, 0)).toEqual(['vitals'])
    expect(changedParts(before, { ...before, weather: at('1@1') }, 0)).toEqual([])
  })
  it('without stamps from before, are those of since the screens opened', () => {
    const now: Stamps = { vitals: at('3@10', 2), things: at('1@5', 15), items: at('9@1', 4000) }
    expect(changedParts(undefined, now, 1_000)).toEqual(['vitals'])
    expect(changedParts(undefined, now, 8_000)).toEqual(['vitals', 'things'])
  })
  it('come only from an answer that is understood', () => {
    expect(stampsSchema.parse({})).toEqual({})
    expect(stampsSchema.safeParse({ vitals: { stamp: 3, age: 1 } }).success).toBe(false)
    expect(stampsSchema.safeParse(null).success).toBe(false)
  })
})

describe('what each part is read for', () => {
  const who = '40000000-0000-4000-8000-000000000001'
  it('a blow reads the sheets and the party, never the satchels or the storeroom', () => {
    expect(reads(['vitals'], ['characters', 'sheet', who])).toBe(true)
    expect(reads(['vitals'], ['characters', 'party-overview'])).toBe(true)
    expect(reads(['vitals'], ['inventory', who])).toBe(false)
    expect(reads(['vitals'], ['catalogue'])).toBe(false)
  })
  it('a thing that is given reads its satchel, and one that is made the storeroom too', () => {
    // What is worn changes the numbers of the table.
    for (const part of ['sheets', 'things', 'items'] as const) {
      expect(reads([part], ['characters', 'equipment'])).toBe(true)
      expect(reads([part], ['characters', 'party-passives'])).toBe(true)
    }
    expect(reads(['things'], ['inventory', who, 'ledger', 'all'])).toBe(true)
    expect(reads(['things'], ['inventory', who])).toBe(true)
    expect(reads(['things'], ['inventory', 'roster'])).toBe(false)
    expect(reads(['things'], ['catalogue'])).toBe(false)
    expect(reads(['items'], ['catalogue'])).toBe(true)
    expect(reads(['items'], ['catalogue', 'search', 'rope', 50])).toBe(true)
  })
  it('tells the list of characters from what hangs from its key', () => {
    expect(reads(['purses'], ['characters', 'all'])).toBe(true)
    expect(reads(['purses'], ['characters', who])).toBe(true)
    expect(reads(['purses'], ['characters', 'lock', who])).toBe(false)
    expect(reads(['people'], ['characters', 'history', who])).toBe(false)
  })
  it('a character that changes hands reads again all that its Player could see', () => {
    for (const key of [
      ['inventory', who],
      ['catalogue'],
      ['proposals', who],
      ['characters', 'lock', who],
      ['characters', 'sheet-summaries'],
      ['characters', 'party-passives'],
      ['characters', 'equipment'],
      ['assignments'],
      ['portraits'],
    ])
      expect(reads(['people'], key), key.join('/')).toBe(true)
  })
  it('leaves alone what has its own signal', () => {
    for (const leaf of ['trades', 'stash', 'quests', 'combat', 'next-session'])
      expect(reads(changeParts, [leaf])).toBe(false)
  })
})
