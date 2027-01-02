import { describe, expect, it } from 'vitest'
import catalogue from '../../../../tests/fixtures/srd/items/basic-items.json'
import magicItems from '../../../../tests/fixtures/srd/items/magic-items.json'
import { basicItemCatalogueSchema } from './basic-items'
import type { ItemDefinition, ItemProperties, ItemStack } from './item'
import {
  curseText,
  inTruth,
  keepsOf,
  kept,
  layersOf,
  mayHide,
  pictureKey,
  proposedFace,
  rarityWord,
  renamed,
  storeroomNotesSchema,
  truthOf,
  withCurse,
  withoutCurse,
} from './secrets'

const basics = basicItemCatalogueSchema.parse(catalogue).items
const { entries: magic } = magicItems as unknown as {
  entries: {
    key: string
    name_es: string
    name_en: string
    data: {
      index: { properties: ItemProperties; category: string; slot_kind: string }
      en: { description: string }
      es: { description: string }
    }
  }[]
}
const item = (over: Partial<ItemDefinition>) =>
  ({
    id: 'a',
    name: 'Ring',
    category: 'gear',
    slot_kind: 'ring',
    icon: 'ring',
    rarity: 'rare',
    properties: {},
    basic_key: null,
    ...over,
  }) as ItemDefinition

describe('RYT-293 the curse of a description', () => {
  it('is the paragraph that begins with it, with or without format, and what follows', () => {
    for (const mark of ['Curse.', '**Curse.**', '***Maldición:***', '### Cursed.', '> Maldita.']) {
      const text = `You see far.\n\n${mark} They burn.\n\nFor ever.`
      expect(withoutCurse(text), mark).toBe('You see far.')
      expect(curseText(text), mark).toBe('They burn.\n\nFor ever.')
    }
    for (const plain of ['It lifts a curse from you.', 'Maldiciones aparte, brilla.', ''])
      expect(withoutCurse(plain)).toBe(plain)
  })
  it('is written back in the words that the server cuts by', () => {
    expect(withCurse('Brilla.', 'Quema.', 'es')).toBe('Brilla.\n\nMaldición. Quema.')
    expect(withCurse('Brilla.\n\nMaldición. Quema.', 'Hiela.', 'es')).toBe(
      'Brilla.\n\nMaldición. Hiela.',
    )
    expect(withCurse('Brilla.\n\nMaldición. Quema.', ' ', 'es')).toBe('Brilla.')
    expect(withCurse('', 'It burns.', 'en')).toBe('Curse. It burns.')
  })
  it('leaves no word of it in what the four cursed items of the rules seem', () => {
    const cursed = magic.filter((entry) => entry.data.index.properties.curse)
    expect(cursed.map((entry) => entry.key).sort()).toEqual([
      'armor-of-vulnerability',
      'berserker-axe',
      'demon-armor',
      'shield-of-missile-attraction',
    ])
    for (const { key, data } of cursed) {
      const { as, keeps } = data.index.properties.curse!
      expect(keeps.length, key).toBeGreaterThan(0)
      for (const text of [as?.en, as?.es, data.en.description, data.es.description])
        expect(withoutCurse(text ?? 'curse'), key).not.toMatch(/curse|maldici|maldit/i)
      expect(curseText(data.en.description), key).not.toBe('')
      expect(curseText(data.es.description), key).not.toBe('')
    }
    // Nothing else of the rules loses a word.
    for (const { key, data } of magic.filter((entry) => !entry.data.index.properties.curse))
      for (const text of [data.en.description, data.es.description])
        expect(withoutCurse(text), key).toBe(text.replace(/^\n+|\n+$/g, ''))
  })
  it('keeps on what nobody may part with and asks for no attunement', () => {
    expect(keepsOf(item({ properties: { curse: { keeps: ['part'] } } }))).toEqual(['doff', 'part'])
    expect(keepsOf(item({ properties: { attunement: true, curse: { keeps: ['part'] } } }))).toEqual(
      ['part'],
    )
    expect(keepsOf(item({}))).toEqual([])
  })
})

describe('RYT-293 the layers of an item', () => {
  const truth = item({ id: 't', name: 'Demon', properties: { curse: { keeps: ['doff'] } } })
  const curse = item({
    id: 'c',
    name: 'Clawed',
    hidden: { next: 't', layer: 'curse', by_rest: true, acts: true },
  })
  const seems = item({
    id: 's',
    name: 'Old mail',
    hidden: { next: 'c', layer: 'identity', by_rest: false, acts: true },
  })
  const all = new Map([truth, curse, seems].map((one) => [one.id, one]))
  it('go from what it seems to what it is', () => {
    expect(layersOf(seems, all).map((one) => one.name)).toEqual(['Old mail', 'Clawed', 'Demon'])
    expect(truthOf(seems, all)).toBe(truth)
    expect(truthOf(truth, all)).toBe(truth)
    // One that has not come yet, or a loop, never hangs the screen.
    expect(layersOf(seems, new Map())).toEqual([seems])
    const loop = item({ id: 'l', hidden: { next: 'l', layer: 'curse', by_rest: true, acts: true } })
    expect(layersOf(loop, new Map([['l', loop]]))).toHaveLength(5)
  })
  it('count for the DM as what they are, and are not in the storeroom', () => {
    const stacks = [
      { id: '1', definition_id: 's' },
      { id: '2', definition_id: 't' },
    ] as ItemStack[]
    expect(inTruth(stacks, all).map((one) => one.definition_id)).toEqual(['t', 't'])
    expect(kept([...all.values()])).toEqual([truth])
  })
  it('come with the values and the faces, and nothing to a Player', () => {
    expect(storeroomNotesSchema.parse(null)).toBeNull()
    expect(storeroomNotesSchema.parse({ values: { a: '12.5' } })).toMatchObject({
      values: { a: 12.5 },
      layers: {},
      faces: {},
      sold: [],
    })
  })
})

describe('RYT-293 what an item seems', () => {
  const real = (key: string) => {
    const { data, name_en, name_es } = magic.find((entry) => entry.key === key)!
    return item({
      ...(data.index as unknown as Partial<ItemDefinition>),
      name: name_es,
      translations: {
        en: { name: name_en, description: '' },
        es: { name: name_es, description: '' },
      },
    })
  }
  it('is proposed by its kind, and remembered once it is written', () => {
    const face = proposedFace(real('ring-of-protection'), basics, 'es')
    expect(face).toMatchObject({ hidden: false, name: 'Anillo', looks: null, sealed: true })
    expect(face.translations?.en?.name).toBe('Ring')
    expect(proposedFace(real('shield-plus1'), basics, 'es')).toMatchObject({
      name: 'Escudo',
      looks: 'shield',
    })
    const named = renamed(face, 'Cobre')
    expect(named).toMatchObject({ name: 'Cobre', translations: null })
    expect(proposedFace(item({ face: named }), basics, 'es')).toBe(named)
  })
  it('only asks about what may hide something', () => {
    expect(mayHide(item({ rarity: 'common' }))).toBe(false)
    for (const one of [
      item({}),
      item({ rarity: 'common', properties: { attunement: true } }),
      item({ rarity: 'common', properties: { curse: { keeps: [] } } }),
    ])
      expect(mayHide(one)).toBe(true)
  })
  it('has the picture it was given, or a plain one of its kind, as any item without one', () => {
    expect(pictureKey(item({ basic_key: 'longsword' }))).toBe('longsword')
    expect(pictureKey(item({ properties: { looks: 'shield' } }))).toBe('shield')
    for (const properties of [{}, { unidentified: true }])
      expect(pictureKey(item({ properties }))).toBe('plainRing')
    expect(pictureKey(item({ slot_kind: 'none' }))).toBeNull()
    expect(pictureKey(item({ slot_kind: 'none', properties: { unidentified: true } }))).toBe(
      'plainBundle',
    )
    expect(pictureKey(item({ category: 'weapon', slot_kind: 'one_hand' }))).toBeNull()
  })
  it('says that nobody knows it in place of how rare it is', () => {
    expect(rarityWord(item({ properties: { unidentified: true } }))).toBe('secret.unidentified')
    expect(rarityWord(item({}))).toBe('inventory.rarity.rare')
  })
})
