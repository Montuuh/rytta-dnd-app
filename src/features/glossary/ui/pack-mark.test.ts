import { describe, expect, it } from 'vitest'
import type { GlossaryEntry } from '../domain/catalog'
import { citesSrd, entrySourceOf, packNameOf, packRefOf } from './pack-mark'

const entry = (
  id: string,
  source: 'srd' | 'homebrew' = 'srd',
  edition: GlossaryEntry['edition'] = '2024',
) => ({ id, source, edition }) as GlossaryEntry
const packs = [
  { ref: 'a1b2c3d4', srd: false, title_en: 'Northern Lore', title_es: 'Saber del Norte' },
  { ref: 'd81fcf21', srd: false, title_en: "Tasha's Cauldron", title_es: 'El caldero de Tasha' },
  { ref: 'e9712236', srd: false, title_en: 'Rytta Homebrew', title_es: 'Rytta Homebrew' },
]
const context = (origin: 'srd' | 'changed' | 'own' | null = 'srd') => ({
  packs,
  language: 'es' as const,
  origin,
  basePack: 'Rytta',
})

describe('pack mark', () => {
  it('reads the reference of a pack entry id', () => {
    expect(packRefOf('spell.a1b2c3d4--frost-lance')).toBe('a1b2c3d4')
    expect(packRefOf('spell.fireball')).toBeNull()
  })
  it('names the pack by language, the base pack by its label, homebrew by nothing', () => {
    expect(packNameOf(entry('spell.a1b2c3d4--frost-lance'), packs, 'es', 'SRD')).toBe(
      'Saber del Norte',
    )
    expect(packNameOf(entry('spell.a1b2c3d4--frost-lance'), packs, 'en', 'SRD')).toBe(
      'Northern Lore',
    )
    expect(packNameOf(entry('spell.fireball'), packs, 'es', 'SRD')).toBe('SRD')
    expect(packNameOf(entry('hb.1', 'homebrew'), packs, 'es', 'SRD')).toBeNull()
    expect(packNameOf(entry('spell.ffffffff--x'), packs, 'es', 'SRD')).toBeNull()
  })

  it('cites the pack an entry comes from, never the SRD (RYT-197)', () => {
    const tasha = entrySourceOf(
      entry('spell.d81fcf21--mind-sliver', 'srd', '2014'),
      66,
      context(null),
    )
    expect(tasha).toEqual({ kind: 'pack', pack: 'El caldero de Tasha', page: 66 })
    expect(citesSrd(tasha)).toBe(false)
    // A pack without a book stores page 1: the line names the pack alone.
    expect(
      entrySourceOf(entry('feature.e9712236--tarot-master-major-the-sun'), 1, context()),
    ).toEqual({ kind: 'pack', pack: 'Rytta Homebrew', page: null })
    // A pack that is not loaded cites nothing rather than the wrong book.
    expect(entrySourceOf(entry('spell.ffffffff--x'), 4, context())).toBeNull()
    expect(entrySourceOf(entry('hb.1', 'homebrew', 'homebrew'), 1, context())).toBeNull()
  })
  it('cites the SRD only for base pack text taken from it', () => {
    expect(entrySourceOf(entry('spell.fireball'), 241, context())).toEqual({
      kind: 'srd',
      page: 241,
    })
    expect(entrySourceOf(entry('spell.fireball'), 241, context(null))).toEqual({
      kind: 'srd',
      page: 241,
    })
    expect(entrySourceOf(entry('rule.flanking', 'srd', '2014'), 92, context())).toEqual({
      kind: 'srd2014',
      page: 92,
    })
    const changed = entrySourceOf(entry('rule.long-rest'), 180, context('changed'))
    expect(changed).toEqual({ kind: 'changed', page: 180, pack: 'Rytta' })
    expect(citesSrd(changed)).toBe(true)
    const own = entrySourceOf(entry('rule.rytta-camp'), 3, context('own'))
    expect(own).toEqual({ kind: 'base', pack: 'Rytta' })
    expect(citesSrd(own)).toBe(false)
  })
})
