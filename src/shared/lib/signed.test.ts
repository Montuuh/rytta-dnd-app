import { describe, expect, it } from 'vitest'
import { MINUS, signed, signedChange, signedTerm, withMinus } from './signed'

describe('signed numbers on screen (RYT-260, F-015)', () => {
  it('writes a bonus with its sign and the true minus', () => {
    expect([signed(3), signed(0), signed(-1)]).toEqual(['+3', '+0', '−1'])
    expect(MINUS.codePointAt(0)).toBe(0x2212)
  })

  it('leaves no change without a sign', () => {
    expect([signedChange(50), signedChange(0), signedChange(-50)]).toEqual(['+50', '0', '−50'])
  })

  it('spaces the terms of a sum', () => {
    expect([signedTerm(2), signedTerm(0), signedTerm(-2)]).toEqual(['+ 2', '+ 0', '− 2'])
  })

  it('changes only a leading hyphen', () => {
    expect(withMinus(-4)).toBe('−4')
    expect(withMinus('-1.234,50')).toBe('−1.234,50')
    expect(withMinus(7)).toBe('7')
    expect(withMinus('5-10')).toBe('5-10')
  })
})
