import { describe, expect, it } from 'vitest'
import { basicItemCatalogueSchema } from './basic-items'
import { alikeWeapon, basesOf, composedName, composeItem } from './compose'
import { itemPropertiesSchema, type ItemDefinition } from './item'
import { packItemIndexSchema } from './pack-items'
import catalogue from '../../../../tests/fixtures/srd/items/basic-items.json'
import magic from '../../../../tests/fixtures/srd/items/magic-items.json'

const { items } = basicItemCatalogueSchema.parse(catalogue)
const { entries } = magic as unknown as {
  entries: {
    key: string
    name_en: string
    name_es: string
    data: {
      index: Record<string, unknown>
      en: { description: string }
      es: { description: string }
    }
  }[]
}
const generic = (key: string) => {
  const entry = entries.find((one) => one.key === key)!
  return {
    id: key,
    name: entry.name_es,
    description: entry.data.es.description,
    translations: {
      en: { name: entry.name_en, description: entry.data.en.description },
      es: { name: entry.name_es, description: entry.data.es.description },
    },
    weight_tenths: 0,
    value_gp: 400,
    ...entry.data.index,
  } as unknown as ItemDefinition
}
const base = (key: string) => items.find((item) => item.key === key)!

describe('RYT-291 a magic item and its base', () => {
  it('every item of the SRD reads, and every base it names exists', () => {
    for (const entry of entries) {
      const index = packItemIndexSchema.safeParse(entry.data.index)
      expect(index.success, entry.key).toBe(true)
      const bases = index.data?.properties.bases
      if (bases)
        expect(basesOf({ properties: { bases } }, items), entry.key).toHaveLength(bases.length)
      // Nothing of what was written is lost on the way to the application.
      expect(itemPropertiesSchema.parse(entry.data.index.properties), entry.key).toEqual(
        entry.data.index.properties,
      )
    }
  })
  it('a weapon +1 is the base and its bonus', () => {
    const made = composeItem(generic('weapon-plus1'), base('longsword'), 'es')
    expect(made).toMatchObject({
      name: 'Espada larga +1',
      category: 'weapon',
      slot_kind: 'one_hand',
      value_gp: 415,
      properties: { dice: '1d8', attackBonus: 1, damageBonus: 1 },
      translations: { en: { name: 'Longsword +1' } },
    })
    expect(made.properties).not.toHaveProperty('bases')
  })
  it('keeps its own name when it has one, and its attunement', () => {
    expect(composeItem(generic('flame-tongue'), base('greatsword'), 'es')).toMatchObject({
      name: 'Lengua de fuego (espadón)',
      slot_kind: 'two_hands',
      properties: { attunement: true, dice: '2d6' },
    })
  })
  it('mithral asks for no Strength and makes no noise', () => {
    expect(composeItem(generic('mithral-armor'), base('plate'), 'en').properties).toMatchObject({
      base: 18,
      strReq: 0,
      stealthDisadvantage: false,
    })
    expect(composedName('Armor +2', 'Breastplate')).toBe('Breastplate +2')
  })
  it('finds the weapon that a home-made one is called like', () => {
    const like = (name: string) => alikeWeapon({ name, translations: null }, items)?.key ?? null
    expect(
      ['Bastón', 'Hoz', 'Daga Degolladora de Recuerdos', 'Sarten', 'Espada larga rota'].map(like),
    ).toEqual(['quarterstaff', 'sickle', 'dagger', null, 'longsword'])
  })
})
