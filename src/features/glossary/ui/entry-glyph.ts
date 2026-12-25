import { abilityGlyphs } from '@/shared/ui/glyphs/abilities'
import { conditionGlyphs } from '@/shared/ui/glyphs/conditions'
import type { GlyphIcon } from '@/shared/ui/glyphs/create-glyph'
import { damageGlyphs } from '@/shared/ui/glyphs/damage-types'
import { schoolGlyphs } from '@/shared/ui/glyphs/spell-schools'
import type { GlossaryEntry } from '../domain/catalog'
import { categoryIcons } from './icon-maps'

/** Keyed by the entry's id, `condition.blinded`. */
const own = new Map<string, GlyphIcon>(
  Object.entries({
    ability: abilityGlyphs,
    condition: conditionGlyphs,
    damage: damageGlyphs,
  }).flatMap(([category, glyphs]) =>
    Object.entries(glyphs).map(([key, glyph]) => [`${category}.${key}`, glyph] as const),
  ),
)

/** What an entry is drawn as: itself when the game has a drawing for it, else its category. */
export const entryGlyph = (entry: Pick<GlossaryEntry, 'id' | 'category' | 'spell'>): GlyphIcon =>
  own.get(entry.id) ??
  (entry.spell ? schoolGlyphs[entry.spell.school] : categoryIcons[entry.category])
