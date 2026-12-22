import { describe, expect, it } from 'vitest'
import { fromFeet } from './distance'
import { feetAround, readRange, typedDistance, typedRange, wholeFeet } from './distance-input'

const units = ['m', 'ft', 'sq'] as const

describe('typed distances', () => {
  it('keeps every whole number of feet, with its sign', () => {
    for (let feet = -60; feet <= 1200; feet += 1)
      for (const unit of units) expect(wholeFeet(fromFeet(feet, unit), unit)! - feet).toBe(0)
  })

  it('refuses what is not whole feet instead of rounding it', () => {
    expect(wholeFeet(9, 'm')).toBe(30)
    expect(wholeFeet(7.5, 'm')).toBe(25)
    expect(wholeFeet(10, 'm')).toBeNull()
    expect(wholeFeet(-1, 'm')).toBeNull()
    expect(wholeFeet(6.5, 'sq')).toBeNull()
    expect(wholeFeet(30.5, 'ft')).toBeNull()
  })

  it('offers the squares on both sides, or whole feet to who reads feet', () => {
    expect(feetAround(10, 'm')).toEqual([30, 35])
    expect(feetAround(3.1, 'm')).toEqual([10, 15])
    expect(feetAround(181, 'm')).toEqual([600, 605])
    expect(feetAround(6.5, 'sq')).toEqual([30, 35])
    expect(feetAround(30.5, 'ft')).toEqual([30, 31])
  })

  it('writes field text without thousands marks', () => {
    expect(typedDistance(25, 'm', ',')).toBe('7,5')
    expect(typedDistance(6000, 'ft', '.')).toBe('6000')
  })
})

describe('typed weapon ranges', () => {
  it('goes from the unit to stored feet and back', () => {
    expect(typedRange('150/600', 'm', ',')).toBe('45/180')
    expect(typedRange('5/15', 'm', ',')).toBe('1,5/4,5')
    expect(typedRange('150/600', 'sq', ',')).toBe('30/120')
    for (const unit of units)
      for (const stored of ['5/15', '20/60', '80/320', '150/600', '1000/9999'])
        for (const separator of [',', '.'])
          expect(readRange(typedRange(stored, unit, separator), unit)).toEqual({
            kind: 'range',
            stored,
          })
  })

  it('says why a text is not a range', () => {
    expect(readRange(' ', 'm')).toEqual({ kind: 'empty' })
    expect(readRange('45', 'm')).toEqual({ kind: 'shape' })
    expect(readRange('45/181', 'm')).toEqual({ kind: 'partial', value: 181 })
    expect(readRange('1.200/4.800', 'm')).toEqual({ kind: 'shape' })
    expect(readRange('30/9000', 'sq')).toEqual({ kind: 'shape' })
  })
})
