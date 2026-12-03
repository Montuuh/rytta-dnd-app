// RYT-212 SDK contract fixture: the living market of the economy fixture. An in-memory copy of
// start_market_event, end_market_event and get_shop_market_notes that moves the same listing rows
// the economy snapshot reads, so a start shows in the next read and an end gives the prices back.
// TEST DATA, never live data. The server's own arithmetic and authorization are verified in
// tests/database/market-events.test.ts.
type Json = Record<string, unknown>
type Listing = {
  id: string
  shop_id: string
  definition_id: string
  price: number
  revision: number
} & Json
type World = {
  shops: Json[]
  listings: Listing[]
  definitions: ({ id: string; category: string } & Json)[]
}
type EventRow = {
  id: string
  name: string
  player_line: string | null
  percent: number
  categories: string[]
  shop_ids: string[]
  status: 'active' | 'ended'
  listing_ids: string[]
  started_at: string
  ended_at: string | null
  revision: number
}

export type MarketOptions = {
  /** An event already running: "Asedio" (+50 %) on weapons in El Yunque. */
  active?: boolean
  /** One ended event, listed under "ended". */
  ended?: boolean
}

const id = (prefix: string, n: number) =>
  `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const portShopId = id('a', 2)
export const swordListingId = id('b', 2)
export const portPotionListingId = id('b', 3)
export const portSwordListingId = id('b', 4)
export const siegeId = id('f', 1)

const priceUnder = (base: number, percents: number[]) => {
  let numerator = BigInt(Math.round(base * 100))
  let denominator = 1n
  for (const percent of percents) {
    numerator *= BigInt(100 + percent)
    denominator *= 100n
  }
  return Number((2n * numerator + denominator) / (2n * denominator)) / 100
}

export function createMarket(world: World, options: MarketOptions) {
  // The market needs a second shop and a few weapons: the sample world has one potion in one shop.
  const forge = world.shops[0] as { id: string }
  world.shops.push({
    id: portShopId,
    revision: 1,
    name: 'Puerto Gris',
    kind: null,
    visibility: 'party',
    mode: 'auto',
    resale_percent: 40,
    is_open: true,
    access: [],
    modifiers: [],
  })
  const swordId = world.definitions.find((d) => d.category === 'weapon')!.id
  const potionId = world.definitions.find((d) => d.category === 'consumable')!.id
  const listing = (listingId: string, shop: string, definition: string, price: number) =>
    world.listings.push({
      id: listingId,
      revision: 1,
      shop_id: shop,
      definition_id: definition,
      price,
      stock: null,
      visibility: 'shop',
      access: [],
    })
  listing(swordListingId, forge.id, swordId, 400)
  listing(portPotionListingId, portShopId, potionId, 50)
  listing(portSwordListingId, portShopId, swordId, 400)

  const events: EventRow[] = []
  const state = new Map<string, { base_price: number; event_price: number }>()
  const category = (definition: string) =>
    world.definitions.find((d) => d.id === definition)!.category
  const percentsOf = (listingId: string, except?: string) =>
    events
      .filter((e) => e.status === 'active' && e.id !== except && e.listing_ids.includes(listingId))
      .map((e) => e.percent)

  function start(body: Json) {
    const payload = body.payload as {
      name: string
      player_line: string | null
      percent: number
      categories: string[]
      shop_ids: string[]
    }
    if (events.filter((e) => e.status === 'active').length >= 20)
      return { status: 400, data: { message: 'Quota exceeded' } }
    const covered = world.listings.filter(
      (l) =>
        payload.shop_ids.includes(l.shop_id) &&
        payload.categories.includes(category(l.definition_id)),
    )
    const event: EventRow = {
      id: String(body.target_event),
      name: payload.name,
      player_line: payload.player_line,
      percent: payload.percent,
      categories: [...payload.categories].sort(),
      shop_ids: [...payload.shop_ids].sort(),
      status: 'active',
      listing_ids: covered.map((l) => l.id).sort(),
      started_at: '2026-12-03T10:00:00Z',
      ended_at: null,
      revision: 1,
    }
    events.push(event)
    const changed: Json[] = []
    for (const l of covered) {
      const known = state.get(l.id)
      const base = known && known.event_price === l.price ? known.base_price : l.price
      const next = priceUnder(base, percentsOf(l.id))
      state.set(l.id, { base_price: base, event_price: next })
      if (next !== l.price) {
        changed.push({
          listing_id: l.id,
          shop_id: l.shop_id,
          definition_id: l.definition_id,
          before: l.price,
          after: next,
        })
        l.price = next
        l.revision += 1
      }
    }
    return { status: 200, data: { event, changed } }
  }

  function end(body: Json) {
    const event = events.find((e) => e.id === body.target_event)
    if (!event) return { status: 403, data: { message: 'Event unavailable' } }
    if (event.revision !== body.expected_revision)
      return { status: 400, data: { message: 'Stale revision' } }
    if (event.status !== 'active') return { status: 400, data: { message: 'Invalid state' } }
    event.status = 'ended'
    event.ended_at = '2026-12-04T10:00:00Z'
    event.revision += 1
    const restored: Json[] = []
    const kept: Json[] = []
    for (const listingId of event.listing_ids) {
      const l = world.listings.find((row) => row.id === listingId)
      const known = state.get(listingId)
      if (!l || !known) continue
      if (l.price !== known.event_price) {
        state.delete(listingId)
        kept.push({
          listing_id: l.id,
          shop_id: l.shop_id,
          definition_id: l.definition_id,
          price: l.price,
        })
        continue
      }
      const remaining = percentsOf(listingId)
      const next = priceUnder(known.base_price, remaining)
      if (next !== l.price) {
        restored.push({
          listing_id: l.id,
          shop_id: l.shop_id,
          definition_id: l.definition_id,
          before: l.price,
          after: next,
        })
        l.price = next
        l.revision += 1
      }
      if (remaining.length === 0) state.delete(listingId)
      else state.set(listingId, { ...known, event_price: next })
    }
    return { status: 200, data: { event, restored, kept } }
  }

  if (options.active)
    start({
      target_event: siegeId,
      payload: {
        name: 'Asedio de Puerto Gris',
        player_line: 'Asedio de Puerto Gris: las armas cuestan más.',
        percent: 50,
        categories: ['weapon'],
        shop_ids: [forge.id, portShopId],
      },
    })
  if (options.ended)
    events.push({
      id: id('f', 9),
      name: 'Feria de otoño',
      player_line: null,
      percent: -20,
      categories: ['gear', 'consumable'],
      shop_ids: [forge.id],
      status: 'ended',
      listing_ids: [],
      started_at: '2026-11-20T10:00:00Z',
      ended_at: '2026-11-27T10:00:00Z',
      revision: 2,
    })

  return {
    /** The snapshot fields (optional in version 1). */
    fields: () => ({
      market_events: [
        ...events.filter((e) => e.status === 'active'),
        ...events.filter((e) => e.status === 'ended'),
      ],
      market_state: [...state].map(([listing_id, s]) => ({ listing_id, ...s })),
    }),
    /** A route answer for the three market functions, or null for any other method. */
    handle(method: string, body: Json): { status: number; data: unknown } | null {
      if (method === 'start_market_event') return start(body)
      if (method === 'end_market_event') return end(body)
      if (method === 'get_shop_market_notes')
        return {
          status: 200,
          data: events
            .filter(
              (e) =>
                e.status === 'active' &&
                e.player_line !== null &&
                e.shop_ids.includes(String(body.target_shop)),
            )
            .map((e) => ({ line: e.player_line })),
        }
      return null
    },
    /** The DM priced a listing by hand during the event: it must stay as left when the event ends. */
    editByHand(listingId: string, price: number) {
      const l = world.listings.find((row) => row.id === listingId)!
      l.price = price
      l.revision += 1
    },
    events: () => events,
  }
}
