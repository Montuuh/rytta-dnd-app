import { describe, expect, it } from 'vitest'
import { coreSpans } from './core-spans'

describe('RYT-204 stat block numbers', () => {
  it('keeps the usual strip for plain numbers', () => {
    expect(coreSpans(['12', '11 (2d8 + 2)', '+2 (12)', '12 m; nadar 9 m'])).toBeNull()
    expect(
      coreSpans(['12', '11', '+2', '9 m; volar 9 m (levitar) (solo contemplador menor)']),
    ).toBeNull()
  })

  it('gives each long formula a row and pairs the short values', () => {
    expect(
      coreSpans([
        '11 + el nivel del conjuro (armadura natural)',
        '40 + 10 por cada nivel del conjuro por encima de 4',
        '+0 (10)',
        '9 m; volar 9 m (levitar) (solo contemplador menor)',
      ]),
    ).toEqual(['full', 'full', 'start', 'end'])
    expect(coreSpans(['11 + the level of the spell', '30', '+2', '9 m'])).toEqual([
      'full',
      'start',
      'end',
      'full',
    ])
    expect(coreSpans(['15', '40 + 10 for each spell level above 4th', '+0', '9 m'])).toEqual([
      'full',
      'full',
      'start',
      'end',
    ])
  })
})
