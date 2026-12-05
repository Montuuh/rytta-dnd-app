import { describe, expect, it } from 'vitest'
import { analyze } from './engine'
import { definition, id, listing, shop, snapshotOf } from './fixtures'
import {
  draftIssue,
  emptyDraft,
  previewEnd,
  previewStart,
  startPayload,
  templates,
  withoutEventPrices,
  type Draft,
} from './market'
import type { MarketEvent } from './market-schema'

const sword = definition(1, { name: 'Sword', category: 'weapon', value_gp: 15 })
const rope = definition(2, { name: 'Rope', category: 'gear', value_gp: 1 })
const potion = definition(3, { name: 'Potion', category: 'consumable', value_gp: 50 })

const event = (n: number, patch: Partial<MarketEvent> = {}): MarketEvent => ({
  id: id('f', n),
  name: `Event ${n}`,
  player_line: null,
  percent: 50,
  categories: ['weapon'],
  shop_ids: [id('a', 1)],
  status: 'active',
  listing_ids: [id('b', 1)],
  started_at: '2026-12-03T10:00:00Z',
  ended_at: null,
  revision: 1,
  ...patch,
})

const base = (patch = {}) =>
  snapshotOf({
    definitions: [sword, rope, potion],
    shops: [shop(1, { name: 'Forge' }), shop(2, { name: 'Port' })],
    listings: [
      listing(1, 1, 1, 15),
      listing(2, 1, 2, 1),
      listing(3, 2, 1, 15),
      listing(4, 2, 3, 50),
    ],
    ...patch,
  })

const draft = (patch: Partial<Draft> = {}): Draft => ({
  ...emptyDraft,
  name: 'Siege',
  percent: 50,
  categories: ['weapon', 'consumable'],
  shopIds: [id('a', 1), id('a', 2)],
  ...patch,
})

describe('RYT-212 templates', () => {
  it('are the four starting points of the plan', () => {
    const by = Object.fromEntries(templates.map((t) => [t.key, t]))
    expect(by.siege).toMatchObject({ percent: 50 })
    expect(by.siege!.categories).toEqual(['weapon', 'armor', 'shield', 'ammo', 'consumable'])
    expect(by.fair).toMatchObject({ percent: -20 })
    expect(by.fair!.categories).toEqual(['gear', 'tool', 'consumable', 'treasure'])
    expect(by.shortage).toMatchObject({ percent: 100, categories: ['consumable', 'gear'] })
    expect(by.bonanza!.percent).toBe(-25)
    expect(by.bonanza!.categories).toHaveLength(9)
  })
})

describe('RYT-212 preview of an event', () => {
  it('prices the chosen categories in the chosen shops, before to after', () => {
    const rows = previewStart(base(), draft())
    expect(rows.map((r) => [r.listingId, r.before, r.after])).toEqual([
      [id('b', 1), 15, 22.5],
      [id('b', 3), 15, 22.5],
      [id('b', 4), 50, 75],
    ])
  })

  it('leaves out shops and categories that were not chosen', () => {
    const rows = previewStart(base(), draft({ shopIds: [id('a', 2)], categories: ['gear'] }))
    expect(rows).toEqual([])
  })

  it('multiplies an event over another one: +50 % then +20 % is x1.8', () => {
    const started = base({
      market_events: [event(1, { listing_ids: [id('b', 1)] })],
      market_state: [{ listing_id: id('b', 1), base_price: 10, event_price: 15 }],
      listings: [listing(1, 1, 1, 15)],
    })
    const rows = previewStart(
      started,
      draft({ percent: 20, categories: ['weapon'], shopIds: [id('a', 1)] }),
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ before: 15, after: 18, stacked: true })
  })

  it('takes a price edited by hand as the new base', () => {
    const edited = base({
      market_events: [event(1)],
      market_state: [{ listing_id: id('b', 1), base_price: 10, event_price: 15 }],
      listings: [listing(1, 1, 1, 20)],
    })
    const rows = previewStart(
      edited,
      draft({ percent: 10, categories: ['weapon'], shopIds: [id('a', 1)] }),
    )
    // base 20, under +50 % and +10 % = 33
    expect(rows[0]).toMatchObject({ before: 20, after: 33 })
  })
})

describe('RYT-212 draft validation', () => {
  const snapshot = base()
  const rows = previewStart(snapshot, draft())
  it('asks for what is missing, in order', () => {
    expect(draftIssue(snapshot, draft({ name: ' ' }), rows)).toBe('name')
    expect(draftIssue(snapshot, draft({ categories: [] }), rows)).toBe('categories')
    expect(draftIssue(snapshot, draft({ shopIds: [] }), rows)).toBe('shops')
    expect(draftIssue(snapshot, draft({ percent: 0 }), rows)).toBe('percent')
    expect(draftIssue(snapshot, draft({ percent: 301 }), rows)).toBe('percent')
    expect(draftIssue(snapshot, draft({ line: ' ' }), rows)).toBe('line')
    expect(draftIssue(snapshot, draft(), [])).toBe('nothing')
    expect(draftIssue(snapshot, draft(), rows)).toBeNull()
  })
  it('refuses the 21st active event', () => {
    const full = base({ market_events: Array.from({ length: 20 }, (_, i) => event(i + 1)) })
    expect(draftIssue(full, draft(), rows)).toBe('quota')
  })
  it('sends the server payload with trimmed text and a null line when Players read nothing', () => {
    expect(startPayload(draft({ name: ' Siege ' }))).toEqual({
      name: 'Siege',
      player_line: null,
      percent: 50,
      categories: ['weapon', 'consumable'],
      shop_ids: [id('a', 1), id('a', 2)],
    })
  })
})

describe('RYT-212 ending an event', () => {
  it('restores untouched listings and keeps the one changed by hand', () => {
    const snapshot = base({
      market_events: [event(1, { listing_ids: [id('b', 1), id('b', 3)] })],
      market_state: [
        { listing_id: id('b', 1), base_price: 10, event_price: 15 },
        { listing_id: id('b', 3), base_price: 10, event_price: 15 },
      ],
      listings: [listing(1, 1, 1, 15), listing(3, 2, 1, 40)],
    })
    const end = previewEnd(snapshot, snapshot.market_events![0]!)
    expect(end.restored.map((r) => [r.listingId, r.before, r.after])).toEqual([
      [id('b', 1), 15, 10],
    ])
    expect(end.kept.map((row) => [row.listingId, row.price])).toEqual([[id('b', 3), 40]])
  })

  it('keeps the other active event on a listing it also covers', () => {
    const snapshot = base({
      market_events: [event(1), event(2, { percent: 20 })],
      market_state: [{ listing_id: id('b', 1), base_price: 10, event_price: 18 }],
      listings: [listing(1, 1, 1, 18)],
    })
    const end = previewEnd(snapshot, snapshot.market_events![0]!)
    expect(end.restored[0]).toMatchObject({ before: 18, after: 12, stacked: true })
  })
})

describe('RYT-212 engine reading prices without events', () => {
  const machine = (priceUnderEvent: number, withEvent: boolean) =>
    snapshotOf({
      definitions: [definition(1, { name: 'Sword', category: 'weapon', value_gp: 15 })],
      shops: [shop(1), shop(2)],
      listings: [listing(1, 1, 1, 15), listing(2, 2, 1, priceUnderEvent)],
      ...(withEvent
        ? {
            market_events: [event(1, { listing_ids: [id('b', 2)], shop_ids: [id('a', 2)] })],
            market_state: [
              { listing_id: id('b', 2), base_price: 15, event_price: priceUnderEvent },
            ],
          }
        : {}),
    })

  it('reads the base price of a listing that holds the event price', () => {
    const read = withoutEventPrices(machine(60, true))
    expect(read.listings.find((l) => l.id === id('b', 2))!.price).toBe(15)
  })

  it('reads a price set by hand as it is', () => {
    const snapshot = machine(60, true)
    snapshot.market_state![0]!.event_price = 30
    expect(withoutEventPrices(snapshot)).toBe(snapshot)
  })

  it('does not raise the spread of one item across shops while an event explains it', () => {
    const without = analyze(machine(60, false))
    const explained = analyze(machine(60, true))
    expect(without.findings.some((f) => f.rule === 'C1')).toBe(true)
    expect(explained.findings.some((f) => f.rule === 'C1')).toBe(false)
  })
})
