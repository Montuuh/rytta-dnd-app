import { expect, it } from 'vitest'
import { allDifferent, drawings } from '@/shared/ui/glyphs/drawn.testing'
import { itemIcons } from './icons'
import { categoryGlyphs, categoryIcons, slotGlyphs } from './item-visuals'

it('draws every stored icon key and every category, no two alike', () => {
  expect(allDifferent(itemIcons)).toBe(true)
  expect(allDifferent(categoryGlyphs)).toBe(true)
  for (const key of Object.values(categoryIcons)) expect(itemIcons[key], key).toBeDefined()
})

it('draws every place on the body', () => {
  expect(drawings(slotGlyphs).filter((name) => name.includes(':'))).toEqual([])
})
