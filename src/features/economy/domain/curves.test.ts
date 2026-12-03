import { describe, expect, it } from 'vitest'
import {
  charterSummary,
  magicDue,
  referenceWealth,
  seedCurve,
  tierOf,
  wealthBand,
  wealthTarget,
  rebaseDraft,
} from './curves'
import { defaultCharter } from './snapshot'

// docs/economy-design.md 6.3, rounded to the table's own precision.
const table: [number, number][] = [
  [1, 150],
  [2, 230],
  [3, 350],
  [4, 530],
  [5, 790],
  [6, 1160],
  [7, 1690],
  [8, 2460],
  [9, 3500],
  [10, 4860],
  [11, 6520],
  [12, 8430],
  [13, 10550],
  [14, 12850],
  [15, 15350],
  [16, 18200],
  [17, 21500],
  [18, 25100],
  [19, 28650],
  [20, 32750],
]

describe('RYT-208 wealth curve', () => {
  it('passes through the SRD anchors exactly', () => {
    expect(referenceWealth(1)).toBeCloseTo(150, 6)
    expect(referenceWealth(5)).toBeCloseTo(787.5, 6)
    expect(referenceWealth(11)).toBeCloseTo(6525, 6)
    expect(referenceWealth(17)).toBeCloseTo(21525, 6)
    expect(referenceWealth(20)).toBeCloseTo(32750, 6)
  })

  it.each(table)('reproduces the design table at level %i (about %i gp)', (level, expected) => {
    expect(Math.abs(referenceWealth(level) / expected - 1)).toBeLessThan(0.01)
  })

  it('never decreases from one level to the next', () => {
    for (let level = 1; level < 20; level++)
      expect(referenceWealth(level + 1)).toBeGreaterThan(referenceWealth(level))
  })

  it('builds the bands of the table and narrows or widens them with the tolerance', () => {
    const normal = wealthBand(5, defaultCharter)
    expect(normal.low).toBeCloseTo(393.75, 1)
    expect(normal.high).toBeCloseTo(1575, 1)
    const strict = wealthBand(5, { ...defaultCharter, tolerance: 'strict' })
    expect(strict.high / strict.target).toBe(1.5)
    const loose = wealthBand(5, { ...defaultCharter, tolerance: 'loose' })
    expect(loose.low).toBeCloseTo(262.5, 1)
  })

  it('scales the whole curve by the wealth factor', () => {
    expect(wealthTarget(5, { ...defaultCharter, wealth_factor: 2 })).toBeCloseTo(1575, 1)
  })

  it('lets custom anchors replace the curve, log-linear between them and flat beyond', () => {
    const custom = {
      ...defaultCharter,
      wealth_factor: 4,
      custom_curve: [
        { level: 3, gp: 100 },
        { level: 5, gp: 400 },
      ],
    }
    expect(wealthTarget(1, custom)).toBe(100)
    expect(wealthTarget(3, custom)).toBeCloseTo(100, 6)
    expect(wealthTarget(4, custom)).toBeCloseTo(200, 6)
    expect(wealthTarget(9, custom)).toBe(400)
  })

  it('seeds a custom curve from the reference anchors', () => {
    expect(seedCurve({ wealth_factor: 2 })[1]).toEqual({ level: 5, gp: 1575 })
  })
})

describe('RYT-208 magic allotment', () => {
  it('follows the SRD tiers', () => {
    expect(tierOf(1)).toBe('start')
    expect(tierOf(4)).toBe('low')
    expect(tierOf(5)).toBe('mid')
    expect(tierOf(16)).toBe('high')
    expect(tierOf(17)).toBe('top')
  })

  it('multiplies by characters and the magic factor', () => {
    expect(magicDue('mid', defaultCharter, 4)).toEqual({
      common: 4,
      uncommon: 4,
      rare: 0,
      very_rare: 0,
    })
    expect(magicDue('top', { ...defaultCharter, magic_factor: 0.5 }, 4).rare).toBe(6)
    expect(magicDue('top', { ...defaultCharter, magic_factor: 0 }, 4).rare).toBe(0)
  })
})

describe('RYT-208 charter line', () => {
  it('names presets and falls back to custom values', () => {
    expect(charterSummary({ ...defaultCharter, magic_factor: 0.5 }).magic).toBe('low')
    expect(charterSummary({ ...defaultCharter, wealth_factor: 1.5 }).wealth).toBe('custom')
    expect(
      charterSummary({ ...defaultCharter, custom_curve: [{ level: 1, gp: 100 }] }).wealth,
    ).toBe('curve')
  })
})

describe('rebaseDraft', () => {
  const draft = {
    wealth_factor: 1,
    magic_factor: 0.5,
    price_index: 1.2,
    tolerance: 'normal' as const,
    rewards_per_level: 8,
    custom_curve: null,
  }
  it('puts only the fields the DM changed on top of the fresh charter', () => {
    const fresh = { ...draft, tolerance: 'strict' as const, rewards_per_level: 9 }
    const mine = { ...draft, price_index: 1.3 }
    expect(rebaseDraft(draft, mine, fresh)).toEqual({ ...fresh, price_index: 1.3 })
  })
  it('keeps the DM value when both sides changed the same field', () => {
    const fresh = { ...draft, wealth_factor: 2 }
    const mine = { ...draft, wealth_factor: 4 }
    expect(rebaseDraft(draft, mine, fresh).wealth_factor).toBe(4)
  })
})
