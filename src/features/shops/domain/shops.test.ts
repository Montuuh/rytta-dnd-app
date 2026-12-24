import { describe, expect, it } from 'vitest'
import {
  askedTotal,
  cartPounds,
  cartTotal,
  effectiveLinePrice,
  filterListings,
  intentOf,
  knownAfter,
  lineGp,
  maxPurchasable,
  modifiedPrice,
  orderSchema,
  orderVariant,
  ownership,
  reconcileCart,
  sellableUnits,
  shopError,
  sumGp,
  type Listing,
  type OrderLine,
  type ShopAction,
} from './shops'
import { newRequestId } from '@/shared/lib/request-id'

const listing = (over: Partial<Listing> = {}, item: Partial<Listing['item']> = {}): Listing => ({
  id: newRequestId(),
  price: 50,
  unit_price: 40,
  stock: 2,
  exclusive: false,
  item: {
    id: newRequestId(),
    name: 'Healing potion',
    category: 'consumable',
    icon: 'flask-round',
    rarity: 'common',
    weight_tenths: 5,
    description: '',
    slot_kind: 'none',
    properties: {},
    ...item,
  },
  ...over,
})
const stack = (
  definition_id: string,
  quantity: number,
  source: string,
  equipped_slot: string | null = null,
) => ({
  definition_id,
  quantity,
  source,
  equipped_slot,
})

describe('shop pricing', () => {
  it('samples modified prices to the copper and never goes negative', () => {
    expect(modifiedPrice(50, -20)).toBe(40)
    expect(modifiedPrice(15, -50)).toBe(7.5)
    expect(modifiedPrice(10, -100)).toBe(0)
    expect(modifiedPrice(10, 25)).toBe(12.5)
    expect(modifiedPrice(0.05, 10)).toBe(0.06)
  })
  it('rounds modified prices half up in whole copper, as the server does', () => {
    // Float maths gives 1.695 → 1.69; 113 cp × 150 % = 169.5 cp → 170 cp.
    expect(modifiedPrice(1.13, 50)).toBe(1.7)
    expect(modifiedPrice(0.01, 50)).toBe(0.02)
    expect(modifiedPrice(0.01, 49)).toBe(0.01)
    expect(modifiedPrice(2.35, -10)).toBe(2.12)
    expect(modifiedPrice(19.99, 100)).toBe(39.98)
  })
  it('adds decimal gold in copper so totals never drift', () => {
    expect(sumGp([0.1, 0.2])).toBe(0.3)
    expect(lineGp(0.1, 3)).toBe(0.3)
    expect(sumGp([19.99, 0.01, -5.5])).toBe(14.5)
    const pennies = listing({ unit_price: 0.1, stock: null })
    const lines = [{ listingId: pennies.id, quantity: 3, offeredPrice: null }]
    expect(cartTotal(lines, [pennies], 'auto')).toBe(0.3)
    expect(
      cartTotal(
        [{ listingId: pennies.id, quantity: 7, offeredPrice: 0.07 }],
        [pennies],
        'approval',
      ),
    ).toBe(0.49)
  })
  it('weighs carts in lb, preferring weight_lb over the legacy tenths', () => {
    const rope = listing({}, { weight_tenths: 100, weight_lb: 0.125 })
    expect(cartPounds([{ listingId: rope.id, quantity: 3, offeredPrice: null }], [rope])).toBe(
      0.375,
    )
  })
  it('totals carts at list price, or offers in approval shops, with weight in lb', () => {
    const potion = listing()
    const sword = listing({ unit_price: 15, stock: null }, { name: 'Longsword', weight_tenths: 30 })
    const lines = [
      { listingId: potion.id, quantity: 2, offeredPrice: 30 },
      { listingId: sword.id, quantity: 1, offeredPrice: null },
    ]
    expect(cartTotal(lines, [potion, sword], 'auto')).toBe(95)
    expect(cartTotal(lines, [potion, sword], 'approval')).toBe(75)
    expect(cartPounds(lines, [potion, sword])).toBe(4)
  })
  it('reconciles carts with current stock and removed listings', () => {
    const potion = listing({ stock: 1 })
    expect(
      reconcileCart(
        [
          { listingId: potion.id, quantity: 3, offeredPrice: null },
          { listingId: newRequestId(), quantity: 1, offeredPrice: null },
        ],
        [potion],
      ),
    ).toEqual([{ listingId: potion.id, quantity: 1, offeredPrice: null }])
    expect(maxPurchasable({ stock: null })).toBe(999)
    expect(
      reconcileCart(
        [{ listingId: potion.id, quantity: 1, offeredPrice: null }],
        [listing({ id: potion.id, stock: 0 })],
      ),
    ).toEqual([])
  })
  it('uses the final, countered, offered then list price', () => {
    const line: OrderLine = {
      id: newRequestId(),
      definition_id: newRequestId(),
      item_name: 'Rope',
      icon: 'package',
      quantity: 1,
      unit_price: 10,
      offered_price: 8,
      countered_price: 9,
      final_price: null,
      reverted_quantity: 0,
    }
    expect(effectiveLinePrice(line)).toBe(9)
    expect(effectiveLinePrice({ ...line, countered_price: null })).toBe(8)
  })
  it('tells purchases, sales and live counter-offers apart and keeps the asked total', () => {
    expect(orderVariant({ kind: 'purchase', status: 'pending' })).toBe('purchase')
    expect(orderVariant({ kind: 'sale', status: 'completed' })).toBe('sale')
    expect(orderVariant({ kind: 'sale', status: 'countered' })).toBe('counter')
    expect(orderVariant({ kind: 'purchase', status: 'countered' })).toBe('counter')
    const line = (unit_price: number, offered_price: number | null, quantity: number) =>
      ({ unit_price, offered_price, quantity }) as OrderLine
    expect(askedTotal({ lines: [line(10, 8, 2), line(5, null, 3)] })).toBe(31)
  })
  it('filters listings by name and category', () => {
    const items = [listing(), listing({}, { name: 'Longsword', category: 'weapon' })]
    expect(filterListings(items, 'sword', 'all').map((l) => l.item.name)).toEqual(['Longsword'])
    expect(filterListings(items, '', 'consumable')).toHaveLength(1)
  })
})

describe('holdings', () => {
  it('counts owned and equipped units across stacks', () => {
    const sword = newRequestId()
    expect(ownership([stack(sword, 2, 'shop'), stack(sword, 1, 'dm', 'main_hand')], sword)).toEqual(
      {
        owned: 3,
        equipped: 1,
      },
    )
  })
  it('only sells loose units the DM or a shop provided', () => {
    const potion = newRequestId()
    const pebble = newRequestId()
    const units = sellableUnits([
      stack(potion, 2, 'shop'),
      stack(potion, 1, 'dm'),
      stack(potion, 1, 'shop', 'belt'),
      stack(pebble, 5, 'player'),
    ])
    expect(units.get(potion)).toBe(3)
    expect(units.has(pebble)).toBe(false)
  })
  it('maps server messages to stable codes', () => {
    expect(shopError('Insufficient gold').code).toBe('insufficient_gold')
    expect(shopError('network down').code).toBe('unavailable')
  })
})

it('RYT-265 an order says whether its gold is for the stash; one of before is not', () => {
  const id = newRequestId()
  const order = {
    id,
    kind: 'sale',
    status: 'pending',
    total: 25,
    refunded: 0,
    player_note: '',
    dm_note: '',
    created_at: '',
    updated_at: '',
    closed_at: null,
    shop: { id, name: 'Mercado del puerto', mode: 'approval', kind: null },
    character: { id, name: 'Ilse' },
    lines: [],
  }
  expect(orderSchema.parse(order).pays_stash).toBe(false)
  expect(orderSchema.parse({ ...order, pays_stash: true }).pays_stash).toBe(true)
})

it('RYT-265 an order without an answer is only settled by the server’s word on it', () => {
  for (const code of ['unavailable', 'forbidden', 'lost'] as const)
    expect(knownAfter(true, code)).toBe('lost')
  expect(knownAfter(true, 'insufficient_items')).toBe('insufficient_items')
  expect(knownAfter(false, 'unavailable')).toBe('unavailable')
})

it('RYT-265 the same intent is told by what it says, not by its request id', () => {
  const sale: ShopAction = {
    kind: 'sell',
    shopId: 'a',
    characterId: 'b',
    lines: [{ definitionId: 'c', quantity: 1, offeredPrice: null }],
    note: '',
    toStash: true,
    requestId: '1',
  }
  expect(intentOf({ ...sale, requestId: '2' })).toBe(intentOf(sale))
  expect(intentOf({ ...sale, toStash: false })).not.toBe(intentOf(sale))
})
