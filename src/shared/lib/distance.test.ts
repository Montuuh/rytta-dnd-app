import { describe, expect, it } from 'vitest'
import {
  defaultDistanceUnit,
  distanceStep,
  formatDistanceValue,
  fromFeet,
  toFeet,
} from './distance'

describe('distance units', () => {
  it('uses the conversion of the Spanish rulebooks', () => {
    expect([5, 10, 15, 30, 60, 150, 600].map((ft) => fromFeet(ft, 'm'))).toEqual([
      1.5, 3, 4.5, 9, 18, 45, 180,
    ])
    expect([5, 30, 600].map((ft) => fromFeet(ft, 'sq'))).toEqual([1, 6, 120])
    expect(fromFeet(35, 'ft')).toBe(35)
  })

  it('goes there and back without losing a foot', () => {
    for (let feet = 0; feet <= 1200; feet += 1)
      for (const unit of ['m', 'ft', 'sq'] as const)
        expect(toFeet(fromFeet(feet, unit), unit)).toBe(feet)
  })

  it('keeps the sign of a penalty', () => {
    expect(fromFeet(-10, 'm')).toBe(-3)
    expect(toFeet(-3, 'm')).toBe(-10)
  })

  it('writes the value as the language does', () => {
    expect(formatDistanceValue(15, 'm', 'es')).toBe('4,5')
    expect(formatDistanceValue(15, 'm', 'en')).toBe('4.5')
    expect(formatDistanceValue(30, 'sq', 'es')).toBe('6')
  })

  it('follows the language when nobody chose, and steps by one square', () => {
    expect([defaultDistanceUnit('es'), defaultDistanceUnit('en-GB')]).toEqual(['m', 'ft'])
    expect([distanceStep('m'), distanceStep('ft'), distanceStep('sq')]).toEqual([1.5, 5, 1])
  })
})
