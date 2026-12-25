import { expect, it } from 'vitest'
import { allDifferent, drawings, wrong } from '@/shared/ui/glyphs/drawn.testing'
import { typeGlyphs } from './bestiary-glyphs'
import { bandGlyphs } from './builder-parts'

it('draws the fourteen creature types and the five difficulties, no two alike', () => {
  expect(Object.keys(typeGlyphs)).toHaveLength(14)
  for (const map of [typeGlyphs, bandGlyphs]) {
    expect(wrong(drawings(map))).toEqual([])
    expect(allDifferent(map)).toBe(true)
  }
})
