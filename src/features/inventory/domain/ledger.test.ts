import { describe, expect, it } from 'vitest'
import type { InventoryEvent } from './item'
import { ledgerDays, priceOf, wornOutcome, type WornRow } from './ledger'

let n = 0
const event = (
  kind: InventoryEvent['kind'],
  minute: number,
  after: Record<string, unknown> = {},
  over: Partial<InventoryEvent> = {},
): InventoryEvent => ({
  id: `e${++n}`,
  character_id: 'c',
  item_id: 'i',
  actor_id: 'ana',
  kind,
  quantity_delta: 0,
  after_value: after,
  undo_of: null,
  undone_by: null,
  created_at: new Date(2026, 11, 31, 20, minute).toISOString(),
  kit_id: null,
  ...over,
})

describe('RYT-292 the ledger by days', () => {
  it('RYT-293 never counts what was found out as a change of equipment', () => {
    const days = ledgerDays([
      event('equip', 32, { definition_id: 'sword' }),
      event('equip', 32, { definition_id: 'ring', reveal: 'identity', was: 'copper' }),
      event('unequip', 31, { definition_id: 'mail', curse: 'lifted' }),
      event('unequip', 31, { definition_id: 'shield' }),
    ])
    expect(days[0]!.rows.map((row) => row.type)).toEqual(['worn', 'event', 'event', 'worn'])
  })
  it('puts together the changes of equipment of one hand', () => {
    const days = ledgerDays([
      event('equip', 32, { definition_id: 'great' }),
      event('unequip', 32, { definition_id: 'shield' }),
      event('unequip', 31, { definition_id: 'sword' }),
      event('use', 30, { definition_id: 'potion' }),
      event('equip', 29, { definition_id: 'sword' }),
      event('equip', 28, { definition_id: 'ring' }, { actor_id: 'dm' }),
      event('equip', 1, { definition_id: 'ring' }, { actor_id: 'dm' }),
    ])
    expect(days).toHaveLength(1)
    expect(
      days[0]!.rows.map((row) => (row.type === 'event' ? row.event.kind : row.events.length)),
    ).toEqual([3, 'use', 1, 1, 1])
    expect(wornOutcome(days[0]!.rows[0] as WornRow)).toEqual({
      on: ['great'],
      off: ['shield', 'sword'],
    })
  })
  it('says nothing of what went on and off again', () => {
    const row = ledgerDays([
      event('equip', 5, { definition_id: 'sword' }),
      event('unequip', 4, { definition_id: 'dagger' }),
      event('equip', 3, { definition_id: 'dagger' }),
      event('unequip', 2, { definition_id: 'sword' }),
      event('equip', 1, { definition_id: 'ring' }),
    ])[0]!.rows[0] as WornRow
    expect(wornOutcome(row)).toEqual({ on: ['ring'], off: [] })
  })
  it('an attunement is a line of its own', () => {
    const rows = ledgerDays([
      event('equip', 3, { definition_id: 'ring', attunement: 'attuned' }),
      event('equip', 2, { definition_id: 'ring' }),
    ])[0]!.rows
    expect(rows.map((row) => row.type)).toEqual(['event', 'worn'])
  })
  it('a new day starts a new part', () => {
    const before = new Date(2026, 11, 30, 23, 58).toISOString()
    const days = ledgerDays([event('use', 0), event('use', 0, {}, { created_at: before })])
    expect(days.map((one) => one.day)).toEqual(['2026-12-31', '2026-12-30'])
  })
  it('finds the price of a purchase in its order', () => {
    const bought = event('purchase', 7, { definition_id: 'rope' }, { quantity_delta: 2 })
    const order = {
      id: 'o',
      closed_at: bought.created_at.replace('Z', '+00:00'),
      shop: { name: 'El Yunque' },
      lines: [{ definition_id: 'rope', unit_price: 1, final_price: 0.5 }],
    }
    expect(priceOf(bought, [order])).toEqual({ shop: 'El Yunque', gold: 1 })
    expect(priceOf(bought, [{ ...order, closed_at: null }])).toBeNull()
    expect(priceOf({ ...bought, kind: 'grant' }, [order])).toBeNull()
  })
})
