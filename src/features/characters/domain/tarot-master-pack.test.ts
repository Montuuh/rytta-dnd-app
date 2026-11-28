import { describe, expect, it } from 'vitest'
import {
  readsAsBody,
  readsAsItem,
  tarot,
  tarotCatalog,
  tarotClassKey,
  tarotEntryProblems,
  tarotFileProblems,
  tarotIndex,
  tarotRef,
} from '../../../../tests/fixtures/packs/tarot-master'
import { buildClassCatalog } from './class-catalog'
import { classFeaturesFor, type LibraryFeature } from './progression'
import type { Build } from './sheet'

const { entries, suits, ranks, majors, cardKey, majorKey } = tarot
const library: LibraryFeature[] = tarotCatalog.entries.flatMap((entry) =>
  entry.feature
    ? [
        {
          id: entry.id,
          name: entry.name,
          classKey: entry.feature.classKey,
          level: entry.feature.level,
          subclass: entry.feature.subclass,
        },
      ]
    : [],
)
const build = (suit: string | null) =>
  ({ classKey: tarotClassKey, subclassKey: suit && `${tarotRef}--${suit}-suit` }) as Build
const gained = (suit: string | null, level: number) =>
  classFeaturesFor(build(suit), level, library).length -
  classFeaturesFor(build(suit), level - 1, library).length

describe('Tarot Master pack content (RYT-188)', () => {
  it('is a valid import file whose every entry the library accepts', () => {
    expect(tarotFileProblems()).toEqual({ file: null, total: 121, problems: [] })
    expect(tarotEntryProblems()).toEqual([])
    const keys = entries.map((entry) => `${entry.kind}:${entry.key}`)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('reads as a class with its table and four suits', () => {
    expect(tarotIndex.unreadable).toBe(0)
    const catalog = buildClassCatalog(tarotIndex.classRows)
    expect(catalog.classes).toHaveLength(1)
    expect(catalog.classes[0]).toMatchObject({
      key: tarotClassKey,
      hitDie: 6,
      saves: ['wis', 'int'],
      skillCount: 3,
      caster: 'none',
      spellAbility: null,
      subclassLevel: 3,
      improvementLevels: [4, 8, 12, 16, 19],
    })
    expect(catalog.classes[0]!.skills).toHaveLength(7)
    expect(catalog.subclasses.map((sub) => [sub.key, sub.classKey])).toEqual(
      suits.map((suit) => [`${tarotRef}--${suit.key}-suit`, tarotClassKey]),
    )
  })

  it('gives every level of every suit its features, from 1 to 20', () => {
    // The levels the class table names, except the later improvements: the class index carries
    // them, level up offers them, and one feature at 4th describes all of them.
    const classLevels = [1, 2, 3, 4, 5, 7, 9, 11, 13, 15, 17, 18, 20]
    for (let level = 1; level <= 20; level++)
      expect(gained(null, level) > 0, `class level ${level}`).toBe(classLevels.includes(level))
    for (const suit of suits)
      for (const level of [3, 6, 10, 14])
        expect(
          gained(suit.key, level) - gained(null, level),
          `${suit.key} ${level}`,
        ).toBeGreaterThan(0)
    expect(classFeaturesFor(build('strength'), 20, library).map((feature) => feature.name)).toEqual(
      expect.arrayContaining([
        'Burn',
        'Major Arcana',
        'Hocless Pocless',
        'True Strength',
        'Master of Fate',
      ]),
    )
    // Cards are options of the class: no level, never granted as features.
    const cards = new Set([
      ...suits.flatMap((suit) => ranks.map((rank) => cardKey(suit.key, rank.key))),
      ...majors.map(([key]) => majorKey(key)),
    ])
    expect(library.filter((feature) => cards.has(feature.id.split('--')[1]!))).toEqual([])
    expect(library).toHaveLength(16 + 21)
  })

  it('holds the 56 minor and 22 major arcana', () => {
    const ids = new Set(tarotIndex.rows.map((row) => row.id))
    expect(suits.length * ranks.length).toBe(56)
    for (const suit of suits)
      for (const rank of ranks)
        expect(
          ids.has(`feature.${tarotRef}--${cardKey(suit.key, rank.key)}`),
          `${suit.key} ${rank.key}`,
        ).toBe(true)
    expect(majors).toHaveLength(22)
    for (const [key] of majors)
      expect(ids.has(`feature.${tarotRef}--${majorKey(key)}`), key).toBe(true)
    const four = entries.find((entry) => entry.key === cardKey('strength', '4'))!
    expect([four.name_en, four.name_es]).toEqual(['Four of Strength', 'Cuatro de Fuerza'])
  })

  it('has a readable text in both languages, with metric distances in Spanish', () => {
    for (const entry of entries.filter((item) => item.kind === 'feature'))
      for (const language of ['en', 'es'] as const) {
        expect(readsAsBody(entry.data[language]), `${entry.key} ${language}`).toBe(true)
        const words = JSON.stringify(entry.data[language])
        if (language === 'es') expect(words, entry.key).not.toMatch(/\b(feet|foot|ft)\b/)
        else expect(words, entry.key).not.toMatch(/\d+ m\b/)
      }
  })

  it('sells the tarot deck as a tool', () => {
    const deck = entries.find((entry) => entry.kind === 'item')!
    expect(readsAsItem(deck.data.index).data).toMatchObject({ category: 'tool' })
  })
})
