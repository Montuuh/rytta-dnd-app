import { describe, expect, it } from 'vitest'
import { modifiedPrice, resalePrice } from './pricing'

describe('pricing', () => {
  it('rounds a modified price half up to the copper', () => {
    expect(modifiedPrice(1.13, 50)).toBe(1.7)
    expect(modifiedPrice(10, -100)).toBe(0)
    expect(modifiedPrice(2.35, -10)).toBe(2.12)
  })

  it('truncates a resale quote to the copper', () => {
    expect(resalePrice(50, 60)).toBe(30)
    expect(resalePrice(0.99, 50)).toBe(0.49)
    expect(resalePrice(1234.55, 33)).toBe(407.4)
    expect(resalePrice(10, 0)).toBe(0)
  })
})
