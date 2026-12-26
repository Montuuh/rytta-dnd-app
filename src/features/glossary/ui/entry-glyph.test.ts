import { expect, it } from 'vitest'
import { conditionGlyphs } from '@/shared/ui/glyphs/conditions'
import { damageGlyphs } from '@/shared/ui/glyphs/damage-types'
import { drawings, wrong } from '@/shared/ui/glyphs/drawn.testing'
import { schoolGlyphs } from '@/shared/ui/glyphs/spell-schools'
import { entryGlyph } from './entry-glyph'
import { categoryIcons, factIcons } from './icon-maps'

it('draws an entry as the thing it explains, and else as its category', () => {
  expect(entryGlyph({ id: 'condition.blinded', category: 'condition' })).toBe(
    conditionGlyphs.blinded,
  )
  expect(entryGlyph({ id: 'damage.fire', category: 'damage' })).toBe(damageGlyphs.fire)
  expect(entryGlyph({ id: 'action.dash', category: 'action' })).toBe(categoryIcons.action)
  const spell = { level: 3, classes: [], concentration: false, ritual: false }
  expect(
    entryGlyph({
      id: 'spell.fireball',
      category: 'spell',
      spell: { ...spell, school: 'evocation' },
    }),
  ).toBe(schoolGlyphs.evocation)
})

it('draws every category and every quick fact', () => {
  expect(wrong(drawings(categoryIcons))).toEqual([])
  expect(wrong(drawings(factIcons))).toEqual([])
})
