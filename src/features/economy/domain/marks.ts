import { modifiedPrice, resalePrice } from '@/shared/lib/pricing'
import { shopAudience } from './context'
import type { Analysis } from './engine'
import type { Finding, Params } from './findings'
import { subjectIds } from './fixes'
import { rarityBand } from './reference'
import type { Snapshot } from './snapshot'

/**
 * RYT-209: which open findings touch one shop listing, as the words beside its price. A listing a
 * finding does not touch has no mark. Money machines come first, then price contradictions.
 */
export type MarkKind =
  | 'M1'
  | 'M2'
  | 'M3'
  | 'C2.high'
  | 'C2.low'
  | 'C4.consumable'
  | 'C4.permanent'
  | 'C1.high'
  | 'C1.low'

export type ListingMarkInfo = { kind: MarkKind; finding: Finding; params: Params }

const order: MarkKind[] = [
  'M1',
  'M2',
  'M3',
  'C2.high',
  'C2.low',
  'C4.consumable',
  'C4.permanent',
  'C1.high',
  'C1.low',
]

export function listingMarks(
  snapshot: Snapshot,
  analysis: Analysis,
  listingId: string,
): ListingMarkInfo[] {
  const listing = snapshot.listings.find((l) => l.id === listingId)
  if (!listing) return []
  const shop = snapshot.shops.find((s) => s.id === listing.shop_id)
  const definition = snapshot.definitions.find((d) => d.id === listing.definition_id)
  if (!shop || !definition) return []
  const marks: ListingMarkInfo[] = []
  for (const finding of analysis.open) {
    const ids = subjectIds(finding.subject)
    const p = finding.params
    switch (finding.rule) {
      case 'M1':
        if (ids.listing.includes(listing.id))
          marks.push({
            kind: 'M1',
            finding,
            params: { profitGp: p.profitGp!, character: p.character!, resale: p.resale! },
          })
        break
      case 'M2':
        if (ids.item[0] === definition.id && p.shopA === shop.name && p.priceGp === listing.price)
          marks.push({ kind: 'M2', finding, params: { profitGp: p.profitGp!, shopB: p.shopB! } })
        break
      case 'M3':
        if (ids.listing.includes(listing.id))
          marks.push({ kind: 'M3', finding, params: { eachGp: p.eachGp!, rationGp: p.rationGp! } })
        break
      case 'C2':
        if (ids.item[0] === definition.id && definition.rarity !== 'artifact') {
          const band = rarityBand(definition.rarity, definition)
          if (listing.price > 0 && (listing.price < band.low || listing.price > band.high))
            marks.push({
              kind: listing.price < band.low ? 'C2.low' : 'C2.high',
              finding,
              params: { rarity: definition.rarity, refGp: p.refGp! },
            })
        }
        break
      case 'C4':
        if (ids.item[0] === definition.id && listing.price === p.priceGp)
          marks.push({
            kind: finding.text === 'C4.consumable' ? 'C4.consumable' : 'C4.permanent',
            finding,
            params: { rarity: p.rarity!, fixGp: p.fixPriceGp! },
          })
        break
      case 'C1':
        if (ids.item[0] === definition.id) {
          if (p.shopHigh === shop.name && p.highGp === listing.price)
            marks.push({
              kind: 'C1.high',
              finding,
              params: { shopLow: p.shopLow!, lowGp: p.lowGp! },
            })
          else if (p.shopLow === shop.name && p.lowGp === listing.price)
            marks.push({
              kind: 'C1.low',
              finding,
              params: { shopHigh: p.shopHigh!, highGp: p.highGp! },
            })
        }
        break
      default:
        break
    }
  }
  return marks.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
}

export type ResaleReading = {
  /** The highest resale percent at which nobody profits from buying here and selling back (100 = none can). */
  limit: number
  /** Whether the resale asked about already lets someone profit, and who profits the most. */
  profit: { character: string; gp: number } | null
  /** The character whose modifier sets the limit (the deepest discount). */
  binding: { character: string; modifier: number } | null
}

const cents = (gp: number) => Math.round(gp * 100)

/**
 * Where a shop's resale opens a money machine (M1), read live against the slider: for a resale
 * `r` and a character's modifier `m`, buying at round(p x (1 + m)) and selling back at floor(r x p)
 * profits when the second is larger. `override` stands in for a modifier the DM is still moving.
 */
export function readResale(
  snapshot: Snapshot,
  shopId: string,
  resale: number,
  override?: { characterId: string; percent: number; only?: boolean },
): ResaleReading {
  const shop = snapshot.shops.find((s) => s.id === shopId)
  if (!shop) return { limit: 100, profit: null, binding: null }
  const audience = shopAudience(shop, snapshot.characters)
  const definitions = new Map(snapshot.definitions.map((d) => [d.id, d]))
  const people = snapshot.characters
    .filter((character) =>
      override?.only
        ? character.id === override.characterId
        : audience.has(character.id) || character.id === override?.characterId,
    )
    .map((character) => ({
      name: character.name,
      modifier:
        override?.characterId === character.id
          ? override.percent
          : (shop.modifiers.find((m) => m.character_id === character.id)?.percent ?? 0),
    }))
  const prices = snapshot.listings
    .filter(
      (listing) =>
        listing.shop_id === shopId &&
        listing.visibility !== 'hidden' &&
        definitions.get(listing.definition_id)?.category !== 'quest',
    )
    .map((listing) => listing.price)
  const best = (percent: number) => {
    let top: { character: string; gp: number } | null = null
    for (const price of prices)
      for (const person of people) {
        const gain =
          cents(resalePrice(price, percent)) - cents(modifiedPrice(price, person.modifier))
        if (gain > 0 && (!top || gain > cents(top.gp)))
          top = { character: person.name, gp: gain / 100 }
      }
    return top
  }
  let limit = 100
  for (let percent = 0; percent <= 100; percent++)
    if (best(percent)) {
      limit = percent - 1
      break
    }
  const deepest = people.reduce<{ character: string; modifier: number } | null>(
    (low, person) =>
      !low || person.modifier < low.modifier
        ? { character: person.name, modifier: person.modifier }
        : low,
    null,
  )
  return {
    limit,
    profit: best(resale),
    binding: limit < 100 ? deepest : null,
  }
}
