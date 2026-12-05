import { priceUnderEvents } from '@/shared/lib/market-pricing'
import { marketCategories, type MarketCategory, type MarketEvent } from './market-schema'
import type { Snapshot } from './snapshot'

export { marketCategories, type MarketCategory, type MarketEvent }

/** RYT-212: the living market on the client: templates, the preview of an event and its end. */

export const MIN_PERCENT = -75
export const MAX_PERCENT = 300
export const NAME_LIMIT = 80
export const LINE_LIMIT = 160
/** The server refuses a 21st active event. */
export const ACTIVE_LIMIT = 20

export const templateKeys = ['siege', 'fair', 'shortage', 'bonanza'] as const
export type TemplateKey = (typeof templateKeys)[number]

export type Template = { key: TemplateKey; percent: number; categories: MarketCategory[] }

export const templates: Template[] = [
  { key: 'siege', percent: 50, categories: ['weapon', 'armor', 'shield', 'ammo', 'consumable'] },
  { key: 'fair', percent: -20, categories: ['gear', 'tool', 'consumable', 'treasure'] },
  { key: 'shortage', percent: 100, categories: ['consumable', 'gear'] },
  { key: 'bonanza', percent: -25, categories: [...marketCategories] },
]

/** The quick percents next to the stepper; the stepper still reaches every whole number. */
export const percentPresets = [-50, -25, 25, 50, 100] as const

export type Draft = {
  name: string
  percent: number
  categories: MarketCategory[]
  shopIds: string[]
  /** null: Players read nothing. */
  line: string | null
}

export const emptyDraft: Draft = { name: '', percent: 25, categories: [], shopIds: [], line: null }

export type DraftIssue = 'name' | 'percent' | 'categories' | 'shops' | 'line' | 'quota' | 'nothing'

export type PriceRow = {
  listingId: string
  shopId: string
  definitionId: string
  before: number
  after: number
  /** Other active events already cover this listing: the percents multiply. */
  stacked: boolean
}

export const activeEvents = (snapshot: Pick<Snapshot, 'market_events'>) =>
  (snapshot.market_events ?? []).filter((event) => event.status === 'active')
export const endedEvents = (snapshot: Pick<Snapshot, 'market_events'>) =>
  (snapshot.market_events ?? []).filter((event) => event.status === 'ended')

/** The percents of the active events that cover each listing (they hold it in `listing_ids`). */
export function activePercents(events: MarketEvent[] | undefined) {
  const covering = new Map<string, number[]>()
  for (const event of events ?? [])
    if (event.status === 'active')
      for (const id of event.listing_ids)
        covering.set(id, [...(covering.get(id) ?? []), event.percent])
  return covering
}

/**
 * What `start_market_event` would do, from the snapshot: the listings of the chosen shops whose item
 * category is chosen, priced under every active event and this one. The base is the listing price
 * unless it still holds the event price the last event write left (then the stored base).
 */
export function previewStart(snapshot: Snapshot, draft: Draft): PriceRow[] {
  if (draft.percent === 0 || draft.categories.length === 0 || draft.shopIds.length === 0) return []
  const shops = new Set(draft.shopIds)
  const categories = new Set<string>(draft.categories)
  const category = new Map(snapshot.definitions.map((d) => [d.id, d.category]))
  const state = new Map((snapshot.market_state ?? []).map((s) => [s.listing_id, s]))
  const covering = activePercents(snapshot.market_events)
  const rows: PriceRow[] = []
  for (const listing of snapshot.listings) {
    if (!shops.has(listing.shop_id)) continue
    const kind = category.get(listing.definition_id)
    if (!kind || !categories.has(kind)) continue
    const known = state.get(listing.id)
    const base = known && known.event_price === listing.price ? known.base_price : listing.price
    const others = covering.get(listing.id) ?? []
    const after = priceUnderEvents(base, [...others, draft.percent])
    if (after === listing.price) continue
    rows.push({
      listingId: listing.id,
      shopId: listing.shop_id,
      definitionId: listing.definition_id,
      before: listing.price,
      after,
      stacked: others.length > 0,
    })
  }
  return rows
}

export type KeptRow = { listingId: string; shopId: string; definitionId: string; price: number }
export type EndPreview = { restored: PriceRow[]; kept: KeptRow[] }

/**
 * What `end_market_event` would do: each listing the event covered goes back to its base under
 * the events still active; one whose price is no longer the event price was changed by hand and
 * stays as left.
 */
export function previewEnd(snapshot: Snapshot, event: MarketEvent): EndPreview {
  const listings = new Map(snapshot.listings.map((l) => [l.id, l]))
  const state = new Map((snapshot.market_state ?? []).map((s) => [s.listing_id, s]))
  const others = activePercents(
    (snapshot.market_events ?? []).filter((other) => other.id !== event.id),
  )
  const restored: PriceRow[] = []
  const kept: KeptRow[] = []
  for (const id of event.listing_ids) {
    const listing = listings.get(id)
    const known = state.get(id)
    if (!listing || !known) continue
    if (listing.price !== known.event_price) {
      kept.push({
        listingId: id,
        shopId: listing.shop_id,
        definitionId: listing.definition_id,
        price: listing.price,
      })
      continue
    }
    const remaining = others.get(id) ?? []
    const after = priceUnderEvents(known.base_price, remaining)
    if (after !== listing.price)
      restored.push({
        listingId: id,
        shopId: listing.shop_id,
        definitionId: listing.definition_id,
        before: listing.price,
        after,
        stacked: remaining.length > 0,
      })
  }
  return { restored, kept }
}

/** The first thing keeping a draft from starting, in the order the sheet asks for them. */
export function draftIssue(snapshot: Snapshot, draft: Draft, rows: PriceRow[]): DraftIssue | null {
  if (draft.name.trim() === '' || draft.name.trim().length > NAME_LIMIT) return 'name'
  if (draft.categories.length === 0) return 'categories'
  if (draft.shopIds.length === 0) return 'shops'
  if (
    !Number.isInteger(draft.percent) ||
    draft.percent === 0 ||
    draft.percent < MIN_PERCENT ||
    draft.percent > MAX_PERCENT
  )
    return 'percent'
  if (draft.line !== null && (draft.line.trim() === '' || draft.line.trim().length > LINE_LIMIT))
    return 'line'
  if (activeEvents(snapshot).length >= ACTIVE_LIMIT) return 'quota'
  if (rows.length === 0) return 'nothing'
  return null
}

/** The payload `start_market_event` takes. */
export function startPayload(draft: Draft) {
  return {
    name: draft.name.trim(),
    player_line: draft.line === null ? null : draft.line.trim(),
    percent: draft.percent,
    categories: [...draft.categories],
    shop_ids: [...draft.shopIds],
  }
}

/** The names of the event's shops that still exist in the snapshot (archived ones are gone). */
export const eventShopNames = (event: MarketEvent, snapshot: Pick<Snapshot, 'shops'>) => {
  const names = new Map(snapshot.shops.map((s) => [s.id, s.name]))
  return event.shop_ids.flatMap((id) => (names.has(id) ? [names.get(id)!] : []))
}

/**
 * The Treasury rules read what listings cost without events, so a price an event explains is never
 * a contradiction. A listing that still holds the event price is read at its base price; one the DM
 * priced by hand since is read as it is. The snapshot itself is not changed.
 */
export function withoutEventPrices(snapshot: Snapshot): Snapshot {
  const state = snapshot.market_state
  const events = activeEvents(snapshot)
  if (!state || state.length === 0 || events.length === 0) return snapshot
  const covered = new Set(events.flatMap((event) => event.listing_ids))
  const bases = new Map(state.map((s) => [s.listing_id, s]))
  let changed = false
  const listings = snapshot.listings.map((listing) => {
    const known = bases.get(listing.id)
    if (!known || !covered.has(listing.id) || known.event_price !== listing.price) return listing
    changed = true
    return { ...listing, price: known.base_price }
  })
  return changed ? { ...snapshot, listings } : snapshot
}
