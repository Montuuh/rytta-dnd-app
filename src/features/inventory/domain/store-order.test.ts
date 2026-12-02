import { describe, expect, it } from 'vitest'
import type { ItemDefinition } from './item'
import { filterCount, filterItems, noFilter, readOrder, readView, sortItems } from './store-order'

const item = (name: string, extra: Partial<ItemDefinition> = {}): ItemDefinition => ({
  id: crypto.randomUUID(),
  campaign_id: crypto.randomUUID(),
  name,
  category: 'gear',
  icon: 'package',
  rarity: 'common',
  weight_tenths: 0,
  value_gp: null,
  description: '',
  slot_kind: 'none',
  properties: {},
  origin: 'dm',
  archived: false,
  created_by: null,
  revision: 0,
  ...extra,
})

const rope = item('Cuerda', { value_gp: 1, weight_lb: 10 })
const ring = item('Anillo', { category: 'treasure', rarity: 'rare' })
const sword = item('Espada', { category: 'weapon', value_gp: 15, weight_lb: 3, is_template: true })
const potion = item('Poción', { category: 'consumable', rarity: 'uncommon', value_gp: 50 })
const all = [rope, ring, sword, potion]
const names = (items: ItemDefinition[]) => items.map((entry) => entry.name)

describe('RYT-206 storeroom order and filters', () => {
  it('sorts by name both ways', () => {
    expect(names(sortItems(all, { sort: 'name', descending: false }, 'es'))).toEqual([
      'Anillo',
      'Cuerda',
      'Espada',
      'Poción',
    ])
    expect(names(sortItems(all, { sort: 'name', descending: true }, 'es'))[0]).toBe('Poción')
  })

  it('keeps items without a price last in both directions', () => {
    expect(names(sortItems(all, { sort: 'value', descending: false }, 'es'))).toEqual([
      'Cuerda',
      'Espada',
      'Poción',
      'Anillo',
    ])
    expect(names(sortItems(all, { sort: 'value', descending: true }, 'es'))).toEqual([
      'Poción',
      'Espada',
      'Cuerda',
      'Anillo',
    ])
  })

  it('sorts by weight, rarity and category with the name breaking ties', () => {
    expect(names(sortItems(all, { sort: 'weight', descending: true }, 'es')).slice(0, 2)).toEqual([
      'Cuerda',
      'Espada',
    ])
    expect(names(sortItems(all, { sort: 'rarity', descending: true }, 'es'))[0]).toBe('Anillo')
    expect(names(sortItems(all, { sort: 'category', descending: false }, 'es'))[0]).toBe('Espada')
  })

  it('filters by category, rarity, templates and price', () => {
    expect(names(filterItems(all, 'weapon', noFilter))).toEqual(['Espada'])
    expect(names(filterItems(all, 'all', { ...noFilter, rarities: ['rare', 'uncommon'] }))).toEqual(
      ['Anillo', 'Poción'],
    )
    expect(names(filterItems(all, 'all', { ...noFilter, templates: true }))).toEqual(['Espada'])
    expect(names(filterItems(all, 'all', { ...noFilter, price: 'unpriced' }))).toEqual(['Anillo'])
    expect(filterCount({ rarities: ['rare'], templates: true, price: 'priced' })).toBe(3)
    expect(filterCount(noFilter)).toBe(0)
  })

  it('reads remembered choices and keeps the old grid as cards', () => {
    expect(readOrder('{"sort":"weight","descending":true}')).toEqual({
      sort: 'weight',
      descending: true,
    })
    expect(readOrder('{"sort":"nope"}')).toEqual({ sort: 'name', descending: false })
    expect(readOrder(null)).toEqual({ sort: 'name', descending: false })
    expect(readView('grid')).toBe('cards')
    expect(readView('table')).toBe('table')
    expect(readView('other')).toBe('list')
  })
})
