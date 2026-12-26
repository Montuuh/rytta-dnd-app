import { describe, expect, it } from 'vitest'
import { formatJoinCode, isJoinCode, JOIN_ALPHABET, normalizeJoinCode } from './join-code'

describe('table code', () => {
  it('keeps the look-alikes out of the alphabet', () => {
    expect(JOIN_ALPHABET).toHaveLength(30)
    for (const char of '01OILU') expect(JOIN_ALPHABET).not.toContain(char)
  })

  it('normalises case, spaces and hyphens like the server', () => {
    expect(normalizeJoinCode(' k7m-2qx ')).toBe('K7M2QX')
    expect(normalizeJoinCode('k7m\u00a02qx')).toBe('K7M2QX')
    expect(normalizeJoinCode('K7M  2QX')).toBe('K7M2QX')
  })

  it('accepts a complete code however it was typed', () => {
    expect(isJoinCode('K7M2QX')).toBe(true)
    expect(isJoinCode('k7m 2qx')).toBe(true)
    expect(isJoinCode('k7m-2qx')).toBe(true)
  })

  it('refuses short, long and look-alike codes', () => {
    for (const bad of [
      '',
      'K7M2Q',
      'K7M2QXA',
      'K7M2Q0',
      'K7M2QO',
      'K7M2Q1',
      'K7M2QI',
      'K7M2QL',
      'K7M2QU',
      'K7M2Q!',
    ])
      expect(isJoinCode(bad)).toBe(false)
  })

  it('shows three and three, also while it is typed', () => {
    expect(formatJoinCode('k7m2qx')).toBe('K7M 2QX')
    expect(formatJoinCode('K7M-2QX')).toBe('K7M 2QX')
    expect(formatJoinCode('K7')).toBe('K7')
    expect(formatJoinCode('K7M2')).toBe('K7M 2')
  })
})
