import { describe, expect, it } from 'vitest'
import { campaignPainting, derivedCovers, hubPainting, hubPaintings } from './campaign-painting'

const ids = Array.from(
  { length: 24 },
  (_, at) => `2000000${at % 10}-0000-4000-8000-0000000000${String(at).padStart(2, '0')}`,
)
const list = ids.map((id) => ({ id, cover: null as string | null }))

describe('the paintings of My campaigns', () => {
  it('derives a stable painting that never repeats the two before it', () => {
    const drawn = hubPaintings(list)
    expect(hubPaintings(list)).toEqual(drawn)
    drawn.forEach((cover, at) => {
      expect(derivedCovers).toContain(cover)
      expect(drawn.slice(Math.max(0, at - 2), at)).not.toContain(cover)
    })
    expect(drawn[0]).toBe(campaignPainting(list[0]!))
  })

  it('choosing a cover changes that campaign only', () => {
    const before = hubPaintings(list)
    const after = hubPaintings(list.map((c, at) => (at === 3 ? { ...c, cover: 'swamp' } : c)))
    expect(after[3]).toBe('swamp')
    expect(after.filter((_, at) => at !== 3)).toEqual(before.filter((_, at) => at !== 3))
  })

  it('tells what one campaign shows, and what it would show without its stored cover', () => {
    const drawn = hubPaintings(list)
    const stored = list.map((c, at) => (at === 5 ? { ...c, cover: 'swamp' } : c))
    expect(hubPainting(stored, stored[5]!)).toBe('swamp')
    expect(hubPainting(stored, { id: ids[5]!, cover: null })).toBe(drawn[5])
    list.forEach((campaign, at) => expect(hubPainting(list, campaign)).toBe(drawn[at]))
    // A cover this version does not know falls back to the derived one, as in the hub.
    expect(hubPainting(list, { id: ids[2]!, cover: 'moon' })).toBe(drawn[2])
    expect(hubPainting([], list[2]!)).toBe(campaignPainting(list[2]!))
  })
})
