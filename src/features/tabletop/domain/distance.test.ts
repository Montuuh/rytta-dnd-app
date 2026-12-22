import { describe, expect, it } from 'vitest'
import { dialLimits, feetOfSquares, rulerUnits, snapFeet, squaresOfFeet } from './distance'

describe('tabletop distances', () => {
  it('goes between squares and feet', () => {
    expect(feetOfSquares(6)).toBe(30)
    expect(squaresOfFeet(30)).toBe(6)
    expect(squaresOfFeet(27)).toBe(5)
  })

  it('snaps what was typed to whole squares, never to zero', () => {
    expect([1, 2, 3, 7, 26, 27, 500].map(snapFeet)).toEqual([5, 5, 5, 5, 25, 25, 500])
    expect(snapFeet(0)).toBe(5)
  })

  it('puts the chosen unit first and squares second', () => {
    expect(rulerUnits('m', 'es')).toEqual(['m', 'sq'])
    expect(rulerUnits('ft', 'es')).toEqual(['ft', 'sq'])
  })

  it('puts squares first and the language unit second when squares are chosen', () => {
    expect(rulerUnits('sq', 'es')).toEqual(['sq', 'm'])
    expect(rulerUnits('sq', 'en')).toEqual(['sq', 'ft'])
  })

  it('reads feet limits in the reader unit', () => {
    expect(dialLimits('m', 5, 120)).toEqual({ min: 1.5, max: 36 })
    expect(dialLimits('sq', 5, 120)).toEqual({ min: 1, max: 24 })
    expect(dialLimits('ft', 0, 120)).toEqual({ min: 0, max: 120 })
  })
})
