import { describe, expect, it } from 'vitest'
import { healthParts } from './health'

describe('RYT-270 the parts of a health tube', () => {
  it('measures the points and the temporary ones against the maximum', () => {
    expect(healthParts(30, 40, 4)).toEqual({
      points: 75,
      temp: 10,
      full: false,
      empty: false,
      scale: 1,
    })
  })
  it('makes room for temporary points beside full health', () => {
    expect(healthParts(20, 20, 5)).toEqual({
      points: 80,
      temp: 20,
      full: true,
      empty: false,
      scale: 0.8,
    })
  })
  it('never draws the living as empty, nor passes the end', () => {
    expect(healthParts(1, 400).points).toBe(2)
    const both = healthParts(399, 400, 1)
    expect(both.temp).toBe(2)
    expect(both.points + both.temp).toBeLessThanOrEqual(100)
  })
  it('is empty at zero, whatever comes in', () => {
    expect(healthParts(0, 12)).toMatchObject({ points: 0, empty: true, full: false })
    expect(healthParts(-3, 0)).toEqual({
      points: 0,
      temp: 0,
      full: false,
      empty: true,
      scale: 1,
    })
    expect(healthParts(0, 12, 3).temp).toBe(25)
  })
})
