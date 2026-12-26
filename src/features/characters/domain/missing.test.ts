import { describe, expect, it } from 'vitest'
import { srdClass } from '../../../../tests/fixtures/srd/classes'
import { missingItems, originUnset, spellsToChoose, type MissingInput } from './missing'
import type { Spell } from './sheet'

const spell = (id: string, level: number, prepared = level > 0): Spell => ({
  id,
  name: id,
  level,
  concentration: false,
  ritual: false,
  prepared,
  notes: '',
})
const cantrips = (count: number) => Array.from({ length: count }, (_, i) => spell(`c${i}`, 0))
const leveled = (count: number, prepared = true) =>
  Array.from({ length: count }, (_, i) => spell(`s${i}`, 1, prepared))

const origin = {
  speciesKey: 'human',
  speciesLabel: '',
  backgroundKey: 'soldier',
  backgroundLabel: '',
}
const input = (over: Partial<MissingInput> = {}): MissingInput => ({
  build: { ...origin, spells: [] },
  level: 1,
  classDef: srdClass('fighter'),
  inventory: { hands: [{ category: 'weapon' }] },
  kit: { claimable: false },
  levelUpDue: null,
  ...over,
})

describe('missingItems', () => {
  it('is empty for a fighter with a weapon in hand and an origin', () => {
    expect(missingItems(input())).toEqual([])
  })

  it('counts a quick Wizard: three cantrips, a book of six; preparing is not asked', () => {
    const wizard = srdClass('wizard')
    expect(
      missingItems(
        input({
          classDef: wizard,
          build: { ...origin, spells: [...cantrips(3), ...leveled(6, false)] },
        }),
      ),
    ).toEqual([])
    expect(
      missingItems(
        input({ classDef: wizard, build: { ...origin, spells: [...cantrips(2), ...leveled(4)] } }),
      ),
    ).toEqual([
      { kind: 'cantrips', count: 1 },
      { kind: 'spells', count: 2 },
    ])
  })

  it('counts the prepared spells of other casters against the class at its level', () => {
    const cleric = srdClass('cleric')
    expect(
      spellsToChoose({ build: { ...origin, spells: [] }, level: 1, classDef: cleric }),
    ).toEqual({
      cantrips: 3,
      spells: 4,
    })
    // A spell added from the library and not prepared yet still counts as chosen.
    expect(
      spellsToChoose({
        build: { ...origin, spells: [...cantrips(4), ...leveled(5, false)] },
        level: 4,
        classDef: cleric,
      }).cantrips,
    ).toBe(0)
  })

  it('asks nothing of a class without spells, a home-made class or extra spells', () => {
    expect(
      spellsToChoose({ build: { ...origin, spells: [] }, level: 3, classDef: srdClass('fighter') }),
    ).toEqual({
      cantrips: 0,
      spells: 0,
    })
    expect(spellsToChoose({ build: { ...origin, spells: [] }, level: 3, classDef: null })).toEqual({
      cantrips: 0,
      spells: 0,
    })
    expect(
      spellsToChoose({
        build: { ...origin, spells: [...cantrips(9), ...leveled(20)] },
        level: 1,
        classDef: srdClass('wizard'),
      }),
    ).toEqual({ cantrips: 0, spells: 0 })
  })

  it('wants a weapon in a hand, and leads to the kit while it can be claimed', () => {
    expect(missingItems(input({ inventory: { hands: [] } }))).toEqual([
      { kind: 'weapon', via: 'inventory' },
    ])
    expect(missingItems(input({ inventory: { hands: [{ category: 'armor' }] } }))).toEqual([
      { kind: 'weapon', via: 'inventory' },
    ])
    expect(missingItems(input({ inventory: { hands: [] }, kit: { claimable: true } }))).toEqual([
      { kind: 'weapon', via: 'kit' },
    ])
    // The kit line shows even where the Player has no inventory to look at.
    expect(missingItems(input({ inventory: null, kit: { claimable: true } }))).toEqual([
      { kind: 'weapon', via: 'kit' },
    ])
    expect(missingItems(input({ inventory: null }))).toEqual([])
  })

  it('wants species and background, chosen or written by hand', () => {
    expect(originUnset({ ...origin, spells: [], speciesKey: '' })).toBe(true)
    expect(originUnset({ ...origin, spells: [], speciesKey: '', speciesLabel: 'Kenku' })).toBe(
      false,
    )
    expect(
      missingItems(
        input({ build: { ...origin, backgroundKey: '', backgroundLabel: ' ', spells: [] } }),
      ),
    ).toEqual([{ kind: 'origin' }])
  })

  it('puts a pending level up first, then the rest in the card order', () => {
    expect(
      missingItems(
        input({
          classDef: srdClass('cleric'),
          build: { ...origin, speciesKey: '', spells: [] },
          inventory: { hands: [] },
          levelUpDue: { level: 3 },
        }),
      ).map((item) => item.kind),
    ).toEqual(['levelUp', 'cantrips', 'spells', 'weapon', 'origin'])
  })
})
