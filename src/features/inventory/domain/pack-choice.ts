// RYT-228: the storeroom's "In the packs" view. Every item of the campaign's enabled item packs is a
// row of a mirror list: ticked means it is in the storeroom. The DM ticks and unticks, then applies
// the difference: new items are brought in, archived ones come back, unticked ones are taken out.
import { z } from 'zod'
import { rankSearch } from '@/shared/lib/search-rank'
import type { BasicItem, BasicItemDescriptions } from './basic-items'
import { toImportItem } from './catalogue'
import { itemCategories, type ItemCategory, type ItemDefinition } from './item'
import {
  itemDifferences,
  type CampaignItemCatalogue,
  type ItemDifference,
  type ItemSource,
} from './pack-items'

export const removalImpactSchema = z.array(
  z.object({
    id: z.uuid(),
    holders: z.array(z.string()),
    shops: z.array(z.string()),
    open_orders: z.number().int().min(0),
  }),
)
export type RemovalImpact = z.infer<typeof removalImpactSchema>[number]

export type ChoiceRow = {
  key: string
  item: BasicItem
  source: ItemSource
  /** The DM hid the entry in the campaign. */
  hidden: boolean
  /** The storeroom item brought in from this entry, archived or not. */
  definition: ItemDefinition | null
  /** In the storeroom now. */
  held: boolean
  /** What its pack changed since it was brought in (held items only). */
  differences: ItemDifference[]
}

/** The rows of the view: offered entries, then hidden ones, each with its storeroom item. */
export function choiceRows(
  catalogue: CampaignItemCatalogue,
  definitions: readonly ItemDefinition[],
): ChoiceRow[] {
  const byKey = new Map<string, ItemDefinition>()
  for (const definition of definitions) {
    if (!definition.basic_key) continue
    const known = byKey.get(definition.basic_key)
    // A live item wins over an archived one with the same key.
    if (!known || (known.archived && !definition.archived))
      byKey.set(definition.basic_key, definition)
  }
  const row = (item: BasicItem, source: ItemSource, hidden: boolean): ChoiceRow => {
    const definition = byKey.get(item.key) ?? null
    const held = Boolean(definition && !definition.archived)
    return {
      key: item.key,
      item,
      source,
      hidden,
      definition,
      held,
      differences:
        held && definition ? itemDifferences(item, catalogue.descriptions, definition) : [],
    }
  }
  return [
    ...catalogue.items.map((item) => row(item, catalogue.sources[item.key]!, false)),
    ...catalogue.hidden.map((item) => row(item, catalogue.hiddenSources[item.key]!, true)),
  ]
}

/** Ticks the DM changed, by row key: true brings in, false takes out. */
export type Ticks = ReadonlyMap<string, boolean>

/** Whether a row ends up in the storeroom. Hidden rows can only leave it. */
export const isTicked = (row: ChoiceRow, ticks: Ticks) => {
  const wanted = ticks.get(row.key) ?? row.held
  return row.hidden && !row.held ? false : wanted
}

/** What a row will do when the DM applies. */
export type RowFate = 'stays' | 'out' | 'add' | 'none'
export function rowFate(row: ChoiceRow, ticks: Ticks): RowFate {
  const ticked = isTicked(row, ticks)
  if (row.held) return ticked ? 'stays' : 'out'
  return ticked ? 'add' : 'none'
}

export type ChoicePlan = {
  /** Entries without a storeroom item yet. */
  create: BasicItem[]
  /** Archived storeroom items that come back. */
  restore: ItemDefinition[]
  /** Storeroom items taken out. */
  remove: ItemDefinition[]
}
export function choicePlan(rows: readonly ChoiceRow[], ticks: Ticks): ChoicePlan {
  const plan: ChoicePlan = { create: [], restore: [], remove: [] }
  for (const row of rows) {
    const fate = rowFate(row, ticks)
    if (fate === 'out' && row.definition) plan.remove.push(row.definition)
    else if (fate === 'add') {
      if (row.definition) plan.restore.push(row.definition)
      else plan.create.push(row.item)
    }
  }
  return plan
}
export const planSize = (plan: ChoicePlan) => ({
  add: plan.create.length + plan.restore.length,
  remove: plan.remove.length,
})

/** Ticks with these rows set to one state; a row back at its stored state drops out. */
export function withTicks(
  ticks: Ticks,
  rows: readonly ChoiceRow[],
  on: boolean,
): Map<string, boolean> {
  const next = new Map(ticks)
  for (const row of rows) {
    if (row.hidden && !row.held && on) continue
    if (row.held === on) next.delete(row.key)
    else next.set(row.key, on)
  }
  return next
}

/** A group's box: every row ticked, none, or some. */
export function groupState(rows: readonly ChoiceRow[], ticks: Ticks): 'all' | 'none' | 'some' {
  const open = rows.filter((row) => !(row.hidden && !row.held))
  const ticked = open.filter((row) => isTicked(row, ticks)).length
  return ticked === 0 ? 'none' : ticked === open.length ? 'all' : 'some'
}

// ---------------------------------------------------------------------------------------------
// Presets: they tick, they never apply (P3 A).
// ---------------------------------------------------------------------------------------------
export const choicePresets = ['basic', 'armory', 'mundane'] as const
export type ChoicePreset = (typeof choicePresets)[number] | { pack: string }

const armoryCategories: ReadonlySet<ItemCategory> = new Set(['weapon', 'armor', 'shield', 'ammo'])
const common = (row: ChoiceRow) => (row.item.rarity ?? 'common') === 'common'

/** The rows a preset ticks (basic, armory, a pack) among the offered ones. */
export function presetRows(rows: readonly ChoiceRow[], preset: ChoicePreset) {
  const offered = rows.filter((row) => !row.hidden)
  if (typeof preset === 'object') return offered.filter((row) => row.source.packId === preset.pack)
  if (preset === 'basic')
    return offered.filter(
      (row) => common(row) && row.item.category !== 'treasure' && row.item.category !== 'quest',
    )
  if (preset === 'armory')
    return offered.filter((row) => common(row) && armoryCategories.has(row.item.category))
  return []
}

/** Applies a preset: "mundane" unticks the uncommon and rarer rows not yet in the storeroom. */
export function applyPreset(
  rows: readonly ChoiceRow[],
  ticks: Ticks,
  preset: ChoicePreset,
): Map<string, boolean> {
  if (preset === 'mundane')
    return withTicks(
      ticks,
      rows.filter((row) => !row.held && !common(row)),
      false,
    )
  return withTicks(ticks, presetRows(rows, preset), true)
}

// ---------------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------------
export const choiceShows = ['all', 'held', 'changed', 'hidden'] as const
export type ChoiceShow = (typeof choiceShows)[number]
export type ChoiceFilter = {
  search: string
  /** Pack ids shown; empty shows every pack. */
  packs: readonly string[]
  category: ItemCategory | 'all'
  rarity: 'all' | 'common' | 'magic'
  show: ChoiceShow
}
export const openFilter: ChoiceFilter = {
  search: '',
  packs: [],
  category: 'all',
  rarity: 'all',
  show: 'all',
}

type Facet = 'show' | 'packs' | 'category' | 'rarity'
const showRule: Record<ChoiceShow, (row: ChoiceRow) => boolean> = {
  all: (row) => !row.hidden,
  held: (row) => !row.hidden && row.held,
  changed: (row) => !row.hidden && row.differences.length > 0,
  hidden: (row) => row.hidden,
}
const searchLabels = (row: ChoiceRow) => [row.item.name.es, row.item.name.en]

/** Whether a row passes every part of the filter but the search and the one facet left out. */
function passes(row: ChoiceRow, filter: ChoiceFilter, packs: ReadonlySet<string>, skip?: Facet) {
  if (skip !== 'show' && !showRule[filter.show](row)) return false
  if (skip !== 'packs' && packs.size && !packs.has(row.source.packId)) return false
  if (skip !== 'category' && filter.category !== 'all' && row.item.category !== filter.category)
    return false
  if (skip !== 'rarity' && filter.rarity === 'common' && !common(row)) return false
  if (skip !== 'rarity' && filter.rarity === 'magic' && common(row)) return false
  return true
}

/** Rows that pass the filter, best matches first while searching, else by name. */
export function filterRows(
  rows: readonly ChoiceRow[],
  filter: ChoiceFilter,
  language: 'en' | 'es',
): ChoiceRow[] {
  const packs = new Set(filter.packs)
  const kept = rows.filter((row) => passes(row, filter, packs))
  if (filter.search.trim()) return rankSearch(kept, filter.search, searchLabels)
  return kept.sort((a, b) => a.item.name[language].localeCompare(b.item.name[language], language))
}

/** How many of these rows each "show" choice would leave. */
export function showCounts(rows: readonly ChoiceRow[]) {
  return {
    all: rows.filter(showRule.all).length,
    held: rows.filter(showRule.held).length,
    changed: rows.filter(showRule.changed).length,
    hidden: rows.filter(showRule.hidden).length,
  } satisfies Record<ChoiceShow, number>
}

/** The count beside each choice: the rows it would show with the rest of the filter as it is. */
export function filterCounts(rows: readonly ChoiceRow[], filter: ChoiceFilter) {
  const packs = new Set(filter.packs)
  const found = filter.search.trim() ? rankSearch(rows, filter.search, searchLabels) : rows
  const perPack = new Map<string, number>()
  const perCategory = new Map<ItemCategory, number>()
  for (const row of found) {
    if (passes(row, filter, packs, 'packs'))
      perPack.set(row.source.packId, (perPack.get(row.source.packId) ?? 0) + 1)
    if (passes(row, filter, packs, 'category'))
      perCategory.set(row.item.category, (perCategory.get(row.item.category) ?? 0) + 1)
  }
  const tab = new Set(rows.filter(showRule[filter.show]).map((row) => row.item.category))
  return {
    /** Categories of the current show choice, whatever else is filtered, so the list stays put. */
    categories: itemCategories.filter((c) => tab.has(c) || c === filter.category),
    show: showCounts(found.filter((row) => passes(row, filter, packs, 'show'))),
    pack: (id: string) => perPack.get(id) ?? 0,
    category: (category: ItemCategory) => perCategory.get(category) ?? 0,
  }
}

/**
 * A pack row as an item the sheet reads: the pack's version (names, description, rules, weight and
 * price), never the storeroom copy, which the sheet compares against it.
 */
export function packItemPreview(
  row: ChoiceRow,
  language: 'en' | 'es',
  descriptions: Record<'en' | 'es', BasicItemDescriptions>,
): ItemDefinition {
  const item = toImportItem(row.item, language, descriptions)
  return {
    id: row.key,
    campaign_id: '',
    name: item.name,
    description: item.description,
    translations: item.translations,
    category: row.item.category,
    icon: row.item.icon,
    rarity: row.item.rarity ?? 'common',
    slot_kind: row.item.slot_kind,
    properties: row.item.properties,
    weight_lb: item.weight_lb,
    weight_tenths: Math.round(item.weight_lb * 10),
    value_gp: item.value_gp,
    basic_key: row.key,
    origin: 'srd',
    image_path: null,
    archived: false,
    created_by: null,
    revision: 0,
  }
}

/** Splits a list into chunks the RPCs take. */
export function chunks<T>(list: readonly T[], size = 500): T[][] {
  const out: T[][] = []
  for (let start = 0; start < list.length; start += size) out.push(list.slice(start, start + size))
  return out
}
