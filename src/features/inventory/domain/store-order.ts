import { localizedName } from '@/shared/lib/translations'
import {
  itemCategories,
  rarities,
  unitPounds,
  type ItemCategory,
  type ItemDefinition,
} from './item'

/** RYT-206: how the storeroom shows its items. The table needs a tablet or a wider screen. */
export const storeViews = ['list', 'table', 'cards'] as const
export type StoreView = (typeof storeViews)[number]

export const storeSorts = ['name', 'category', 'rarity', 'value', 'weight'] as const
export type StoreSort = (typeof storeSorts)[number]
/** The order is not a filter: it is chosen beside Filters and remembered on the device. */
export type StoreOrder = { sort: StoreSort; descending: boolean }
export const defaultOrder: StoreOrder = { sort: 'name', descending: false }

export type StorePrice = 'all' | 'priced' | 'unpriced'
/** What the Filters sheet narrows; the category has its own tabs above the list. */
export type StoreFilter = {
  rarities: readonly (typeof rarities)[number][]
  templates: boolean
  price: StorePrice
}
export const noFilter: StoreFilter = { rarities: [], templates: false, price: 'all' }

export const filterCount = (filter: StoreFilter) =>
  (filter.rarities.length ? 1 : 0) + (filter.templates ? 1 : 0) + (filter.price === 'all' ? 0 : 1)

export function filterItems(
  items: readonly ItemDefinition[],
  category: ItemCategory | 'all',
  filter: StoreFilter,
) {
  return items.filter(
    (item) =>
      (category === 'all' || item.category === category) &&
      (!filter.rarities.length || filter.rarities.includes(item.rarity)) &&
      (!filter.templates || item.is_template) &&
      (filter.price === 'all' || (filter.price === 'priced') === (item.value_gp !== null)),
  )
}

/**
 * Items in the chosen order. Ties fall back to the name, always A to Z. Items without a price sort
 * after every priced item in both directions, as an empty cell would.
 */
export function sortItems(
  items: readonly ItemDefinition[],
  order: StoreOrder,
  language: string,
): ItemDefinition[] {
  const byName = (a: ItemDefinition, b: ItemDefinition) =>
    localizedName(a, language).localeCompare(localizedName(b, language), language)
  const sign = order.descending ? -1 : 1
  const key = (item: ItemDefinition): number | null => {
    switch (order.sort) {
      case 'category':
        return itemCategories.indexOf(item.category)
      case 'rarity':
        return rarities.indexOf(item.rarity)
      case 'value':
        return item.value_gp
      case 'weight':
        return unitPounds(item)
      default:
        return null
    }
  }
  return [...items].sort((a, b) => {
    if (order.sort === 'name') return sign * byName(a, b)
    const left = key(a)
    const right = key(b)
    if (left === null || right === null)
      return left === right ? byName(a, b) : left === null ? 1 : -1
    return sign * (left - right) || byName(a, b)
  })
}

/** Reads a remembered order, falling back to the default for anything it does not know. */
export function readOrder(raw: string | null): StoreOrder {
  try {
    const value = JSON.parse(raw ?? '') as Partial<StoreOrder>
    return (storeSorts as readonly string[]).includes(value.sort ?? '')
      ? { sort: value.sort as StoreSort, descending: value.descending === true }
      : defaultOrder
  } catch {
    return defaultOrder
  }
}

export const readView = (raw: string | null): StoreView =>
  raw === 'grid'
    ? 'cards'
    : (storeViews as readonly string[]).includes(raw ?? '')
      ? (raw as StoreView)
      : 'list'
