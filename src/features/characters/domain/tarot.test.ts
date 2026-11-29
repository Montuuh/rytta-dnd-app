import { describe, expect, it } from 'vitest'
import { tarot } from '../../../../tests/fixtures/packs/tarot-master'
import { applyRest } from './rules'
import type { Build, Vitals } from './sheet'
import {
  burnOutcome,
  cardEntryId,
  drawMajors,
  handKey,
  handOf,
  majorArcana,
  majorEntryId,
  majorsOf,
  romanNumeral,
  setCounter,
  setMajorUsed,
  tarotLimits,
  tarotPackRef,
  tarotRanks,
  tarotSuitOf,
  tarotSuits,
  withCards,
} from './tarot'

describe('tarot hand (RYT-188)', () => {
  it('names the same cards as the pack', () => {
    expect([...tarotSuits]).toEqual(tarot.suits.map((suit) => suit.key))
    expect([...tarotRanks]).toEqual(tarot.ranks.map((rank) => rank.key))
    expect([...majorArcana]).toEqual(tarot.majors.map(([key]) => key))
    const keys = new Set(tarot.entries.map((entry) => `feature.e9712236--${entry.key}`))
    for (const suit of tarotSuits)
      for (const rank of tarotRanks)
        expect(keys.has(cardEntryId('e9712236', { suit, rank }))).toBe(true)
    for (const major of majorArcana) expect(keys.has(majorEntryId('e9712236', major))).toBe(true)
    // Every vitals key fits the 40 characters the sheet allows.
    for (const suit of tarotSuits)
      for (const rank of tarotRanks) expect(handKey({ suit, rank }).length).toBeLessThanOrEqual(40)
  })

  it('recognises a Tarot Master and its suit from any pack', () => {
    expect(tarotPackRef('e9712236--tarot-master')).toBe('e9712236')
    expect(tarotPackRef('wizard')).toBeNull()
    expect(tarotPackRef('e9712236--tarot-mastery')).toBeNull()
    expect(tarotSuitOf('e9712236--wisdom-suit')).toBe('wisdom')
    expect(tarotSuitOf('e9712236--champion')).toBeNull()
  })

  it('adds and removes cards and keeps deck order', () => {
    let uses = withCards({ luck: 1 }, [{ suit: 'wisdom', rank: 'ace' }], true)
    uses = withCards(uses, [{ suit: 'strength', rank: '4' }], true)
    expect(handOf(uses)).toEqual([
      { suit: 'strength', rank: '4' },
      { suit: 'wisdom', rank: 'ace' },
    ])
    uses = withCards(uses, [{ suit: 'strength', rank: '4' }], false)
    expect(uses).toEqual({ luck: 1, 'tarot-hand-wisdom-ace': 1 })
  })

  it('draws distinct major arcana at random and replaces the last draw', () => {
    const sequence = [0, 0, 0.99]
    let at = 0
    const uses = drawMajors({ 'tarot-major-death': 2 }, 3, () => sequence[at++ % sequence.length]!)
    expect(majorsOf(uses)).toEqual([
      { major: 'the-fool', used: false },
      { major: 'the-magician', used: false },
      { major: 'the-world', used: false },
    ])
    const used = setMajorUsed(uses, 'the-world', true)
    expect(majorsOf(used).filter((major) => major.used)).toEqual([
      { major: 'the-world', used: true },
    ])
    for (let run = 0; run < 50; run++) {
      const drawn = majorsOf(drawMajors({}, 2, Math.random))
      expect(new Set(drawn.map((major) => major.major)).size).toBe(2)
    }
  })

  it('grants limits and uses by level, suit and Wisdom', () => {
    expect(tarotLimits(1, null, 3)).toMatchObject({
      handLimit: 1,
      majorDraws: 0,
      reservoir: 0,
      forcedShuffle: 0,
      playsPerAction: 1,
    })
    expect(tarotLimits(7, 'strength', 3)).toMatchObject({
      majorDraws: 2,
      majorUses: 1,
      reservoir: 3,
    })
    expect(tarotLimits(10, 'charisma', 0)).toMatchObject({ handLimit: 20, forcedShuffle: 1 })
    expect(tarotLimits(10, 'wisdom', 4)).toMatchObject({ handLimit: 10, scry: 4, redraw: 0 })
    expect(tarotLimits(15, 'wisdom', 4)).toMatchObject({ majorDraws: 3, majorUses: 2, redraw: 4 })
    expect(tarotLimits(18, null, 2).playsPerAction).toBe(3)
  })

  it('burns 1d4+1 per card, 2d4+2 from 13th level, and draws half', () => {
    expect(burnOutcome(3, 5)).toEqual({ damage: '3d4+3', rollBonus: 6, draw: 1 })
    expect(burnOutcome(3, 13)).toEqual({ damage: '6d4+6', rollBonus: 9, draw: 1 })
    expect(burnOutcome(0, 13).damage).toBeNull()
  })

  it('keeps the hand through a short rest, as the server does', () => {
    let uses = withCards({}, [{ suit: 'charisma', rank: 'king' }], true)
    uses = setCounter(
      drawMajors(uses, 2, () => 0.5),
      'reservoir',
      2,
    )
    uses = setCounter(setCounter(uses, 'scry', 1), 'forcedShuffle', 1)
    const vitals = { tracker_uses: uses, slots_used: Array(9).fill(0) } as unknown as Vitals
    const build = { trackers: [], casterKind: 'none' } as unknown as Build
    const short = applyRest(vitals, build, 10, 'short').tracker_uses
    expect(Object.keys(short).sort()).toEqual(
      [
        'tarot-forced-shuffle',
        'tarot-hand-charisma-king',
        ...Object.keys(uses).filter((key) => key.startsWith('tarot-major-')),
      ].sort(),
    )
    expect(applyRest(vitals, build, 10, 'long').tracker_uses).toEqual({})
  })

  it('writes major arcana numbers in Roman numerals', () => {
    expect(majorArcana.map((_, index) => romanNumeral(index)).slice(17)).toEqual([
      'XVII',
      'XVIII',
      'XIX',
      'XX',
      'XXI',
    ])
    expect(romanNumeral(0)).toBe('0')
    expect(romanNumeral(10)).toBe('X')
    expect(romanNumeral(14)).toBe('XIV')
  })
})
