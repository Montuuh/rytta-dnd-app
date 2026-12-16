// RYT-228: the storeroom's "In the packs" view. Every item of the campaign's enabled item packs is a
// row of a mirror list: ticked means it is in the storeroom. The DM ticks and unticks, then applies
// the difference: new items are brought in, archived ones come back, unticked ones are taken out.
import { z } from 'zod'
import { rankSearch } from '@/shared/lib/search-rank'
import type { BasicItem } from './basic-items'
import type { ItemCategory, ItemDefinition } from './item'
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

/** Rows that pass the filter, best matches first while searching, else by name. */
export function filterRows(
  rows: readonly ChoiceRow[],
  filter: ChoiceFilter,
  language: 'en' | 'es',
): ChoiceRow[] {
  const packs = new Set(filter.packs)
  const kept = rows.filter((row) => {
    if (filter.show === 'hidden' ? !row.hidden : row.hidden) return false
    if (filter.show === 'held' && !row.held) return false
    if (filter.show === 'changed' && row.differences.length === 0) return false
    if (packs.size && !packs.has(row.source.packId)) return false
    if (filter.category !== 'all' && row.item.category !== filter.category) return false
    if (filter.rarity === 'common' && !common(row)) return false
    if (filter.rarity === 'magic' && common(row)) return false
    return true
  })
  if (filter.search.trim())
    return rankSearch(kept, filter.search, (row) => [row.item.name.es, row.item.name.en])
  return kept.sort((a, b) => a.item.name[language].localeCompare(b.item.name[language], language))
}

/** How many rows each "show" choice would leave, for the counts beside them. */
export function showCounts(rows: readonly ChoiceRow[]) {
  return {
    all: rows.filter((row) => !row.hidden).length,
    held: rows.filter((row) => !row.hidden && row.held).length,
    changed: rows.filter((row) => !row.hidden && row.differences.length > 0).length,
    hidden: rows.filter((row) => row.hidden).length,
  } satisfies Record<ChoiceShow, number>
}

/** Splits a list into chunks the RPCs take. */
export function chunks<T>(list: readonly T[], size = 500): T[][] {
  const out: T[][] = []
  for (let start = 0; start < list.length; start += size) out.push(list.slice(start, start + size))
  return out
}
