import { describe, expect, it } from 'vitest'
import { mistField } from './mist'

describe('the mist', () => {
  it('joins itself on every side and never leaves its range', () => {
    const field = mistField()
    for (let i = 0; i < 40; i++) {
      const at = i / 40
      expect(field(0, at)).toBeCloseTo(field(1, at), 6)
      expect(field(at, 0)).toBeCloseTo(field(at, 1), 6)
      for (let j = 0; j < 40; j++) {
        const value = field(at, j / 40)
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(1)
      }
    }
  })
})
