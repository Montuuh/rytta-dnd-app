import { describe, expect, it } from 'vitest'
import { MAX_LISTING_PRICE, priceUnderEvents } from './market-pricing'

describe('priceUnderEvents', () => {
  it('keeps the base without events', () => {
    expect(priceUnderEvents(12.34, [])).toBe(12.34)
    expect(priceUnderEvents(0, [50])).toBe(0)
  })

  it('stacks events by multiplying', () => {
    expect(priceUnderEvents(100, [50, 20])).toBe(180)
    expect(priceUnderEvents(100, [20, 50])).toBe(180)
    expect(priceUnderEvents(10, [-75])).toBe(2.5)
    expect(priceUnderEvents(10, [300])).toBe(40)
  })

  it('rounds half up to the copper once, after every factor', () => {
    // 0.15 × 1.5 = 0.225 → 0.23 (half up)
    expect(priceUnderEvents(0.15, [50])).toBe(0.23)
    // 1.13 × 1.1 × 1.1 = 1.36730 → 1.37; rounding after each step would give 1.24 → 1.36
    expect(priceUnderEvents(1.13, [10, 10])).toBe(1.37)
    // 0.05 × 0.75 × 0.75 = 0.028125 → 0.03; per step 0.04 → 0.03 too, but 0.07 differs:
    // 0.07 × 0.75 × 0.75 = 0.039375 → 0.04; per step 0.05 → 0.04
    expect(priceUnderEvents(0.07, [-25, -25])).toBe(0.04)
    // 0.01 × 0.5 = 0.005 → 0.01
    expect(priceUnderEvents(0.01, [-50])).toBe(0.01)
  })

  it('stays exact with many events and caps at the listing limit', () => {
    expect(priceUnderEvents(99.99, Array(20).fill(1))).toBe(122.01)
    expect(priceUnderEvents(MAX_LISTING_PRICE, [300])).toBe(MAX_LISTING_PRICE)
  })

  it('refuses a fractional or impossible percent', () => {
    expect(() => priceUnderEvents(1, [1.5])).toThrow(RangeError)
    expect(() => priceUnderEvents(1, [-101])).toThrow(RangeError)
  })
})
