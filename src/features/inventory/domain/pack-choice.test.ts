import { describe, expect, it } from 'vitest'
import type { BasicItem } from './basic-items'
import type { ItemDefinition } from './item'
import type { CampaignItemCatalogue, ItemSource } from './pack-items'
import {
  applyPreset,
  choicePlan,
  choiceRows,
  filterCounts,
  filterRows,
  groupState,
  openFilter,
  rowFate,
  showCounts,
  withTicks,
} from './pack-choice'

const item = (key: string, extra: Partial<BasicItem> = {}): BasicItem => ({
  key,
  source: 'srd',
  name: { en: key, es: `${key} es` },
  descriptionSource: 'srd',
  category: 'gear',
  icon: 'backpack',
  slot_kind: 'none',
  weightLb: 1,
  costCp: 100,
  properties: {},
  ...extra,
})
const source = (packId = 'srd', entryKey = 'x'): ItemSource => ({
  packId,
  title_en: packId,
  title_es: packId,
  srd: packId === 'srd',
  entryKey,
})
const definition = (key: string, extra: Partial<ItemDefinition> = {}) =>
  ({
    id: `def-${key}`,
    name: key,
    description: '',
    translations: {
      en: { name: key, description: '' },
      es: { name: `${key} es`, description: '' },
    },
    category: 'gear',
    icon: 'backpack',
    slot_kind: 'none',
    weight_lb: 1,
    weight_tenths: 10,
    properties: {},
    basic_key: key,
    archived: false,
    revision: 0,
    ...extra,
  }) as unknown as ItemDefinition

const catalogue = (): CampaignItemCatalogue => {
  const items = [
    item('rope'),
    item('sword', { category: 'weapon' }),
    item('flameTongue', { category: 'weapon', rarity: 'rare' }),
    item('crown', { category: 'treasure' }),
    item('lute', { source: 'rytta' }),
  ]
  return {
    items,
    descriptions: { en: {}, es: {} },
    sources: Object.fromEntries(
      items.map((entry) => [entry.key, source(entry.key === 'lute' ? 'rytta' : 'srd', entry.key)]),
    ),
    packs: [],
    unreadable: 0,
    hidden: [item('bagOfHolding', { rarity: 'uncommon' })],
    hiddenSources: { bagOfHolding: source('srd', 'bag-of-holding') },
  }
}

describe('RYT-228 pack choice', () => {
  const rows = choiceRows(catalogue(), [
    definition('rope'),
    definition('sword', { archived: true }),
    definition('bagOfHolding'),
  ])
  const byKey = (key: string) => rows.find((row) => row.key === key)!

  it('mirrors the storeroom and plans additions, restores and removals', () => {
    expect(byKey('rope').held).toBe(true)
    expect(byKey('sword').held).toBe(false)
    let ticks = withTicks(new Map(), [byKey('sword'), byKey('lute')], true)
    ticks = withTicks(ticks, [byKey('rope')], false)
    expect(rowFate(byKey('rope'), ticks)).toBe('out')
    const plan = choicePlan(rows, ticks)
    expect(plan.create.map((entry) => entry.key)).toEqual(['lute'])
    expect(plan.restore.map((entry) => entry.id)).toEqual(['def-sword'])
    expect(plan.remove.map((entry) => entry.id)).toEqual(['def-rope'])
    // Ticking back to the stored state drops the change.
    expect(withTicks(ticks, [byKey('rope')], true).has('rope')).toBe(false)
  })

  it('never brings in a hidden entry but can take one out', () => {
    expect(withTicks(new Map(), [byKey('bagOfHolding')], true).size).toBe(0)
    const out = withTicks(new Map(), [byKey('bagOfHolding')], false)
    expect(choicePlan(rows, out).remove.map((entry) => entry.id)).toEqual(['def-bagOfHolding'])
  })

  it('presets tick without touching what the DM keeps', () => {
    const basic = applyPreset(rows, new Map(), 'basic')
    expect([...basic.keys()].sort()).toEqual(['lute', 'sword'])
    const armory = applyPreset(rows, new Map(), 'armory')
    expect([...armory.keys()]).toEqual(['sword'])
    const everything = applyPreset(rows, new Map(), { pack: 'srd' })
    expect([...everything.keys()].sort()).toEqual(['crown', 'flameTongue', 'sword'])
    const mundane = applyPreset(rows, everything, 'mundane')
    expect([...mundane.keys()].sort()).toEqual(['crown', 'sword'])
    expect(
      groupState(
        rows.filter((row) => row.item.category === 'weapon'),
        mundane,
      ),
    ).toBe('some')
  })

  it('filters by show, pack, category and rarity', () => {
    const keys = (filter: Partial<typeof openFilter>) =>
      filterRows(rows, { ...openFilter, ...filter }, 'en').map((row) => row.key)
    expect(keys({ show: 'hidden' })).toEqual(['bagOfHolding'])
    expect(keys({ show: 'held' })).toEqual(['rope'])
    expect(keys({ packs: ['rytta'] })).toEqual(['lute'])
    expect(keys({ category: 'weapon', rarity: 'magic' })).toEqual(['flameTongue'])
    expect(keys({ search: 'swo' })).toEqual(['sword'])
    expect(showCounts(rows)).toEqual({ all: 5, held: 1, changed: 0, hidden: 1 })
  })

  it('counts each choice with the rest of the filter applied', () => {
    const counts = (filter: Partial<typeof openFilter>) =>
      filterCounts(rows, { ...openFilter, ...filter })
    const open = counts({})
    expect(open.show).toEqual({ all: 5, held: 1, changed: 0, hidden: 1 })
    expect([open.category('weapon'), open.pack('srd'), open.pack('rytta')]).toEqual([2, 4, 1])
    // Magic items only: the categories and packs count magic rows; the category list stays put.
    const magic = counts({ rarity: 'magic' })
    expect(magic.category('weapon')).toBe(1)
    expect(magic.categories).toEqual(open.categories)
    // A category leaves the category counts alone but narrows the packs and the show choices.
    const weapons = counts({ category: 'weapon' })
    expect(weapons.category('weapon')).toBe(2)
    expect(weapons.category(open.categories.find((c) => c !== 'weapon')!)).toBeGreaterThan(0)
    expect(weapons.pack('rytta')).toBe(0)
    expect(weapons.show.all).toBe(2)
    // The search narrows every count.
    const sword = counts({ search: 'swo' })
    expect([sword.category('weapon'), sword.pack('srd'), sword.show.all]).toEqual([1, 1, 1])
    // On the hidden choice the counts are of hidden rows.
    expect(counts({ show: 'hidden' }).pack('srd')).toBe(1)
  })
})
