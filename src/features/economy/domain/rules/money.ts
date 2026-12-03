import { modifiedPrice, resalePrice, toCents } from '@/shared/lib/pricing'
import { exposureOf, listingAudience, modifierOf, type Context } from '../context'
import { fingerprintOf, severityOf, type Exposure, type RawFinding } from '../findings'
import { rationGp } from '../reference'
import type { SnapshotListing, SnapshotShop } from '../snapshot'

const gp = (cents: number) => cents / 100

/**
 * M1: in one shop a character resells at more than they paid. For modifier m the shop buys at
 * floor(r x p) and sells at round(p x (1 + m)); stock does not lower it (a sale back restocks the
 * listing), so only the shop's mode, openness and audience decide the exposure.
 */
export function m1(ctx: Context): RawFinding[] {
  const out: RawFinding[] = []
  for (const shop of ctx.snapshot.shops) {
    if (!shop.is_open || shop.resale_percent <= 0) continue
    const audience = ctx.audience.get(shop.id)!
    for (const listing of ctx.listingsByShop.get(shop.id) ?? []) {
      const seen = listingAudience(listing, audience)
      if (seen.size === 0) continue
      const definition = ctx.definitions.get(listing.definition_id)
      if (!definition || definition.category === 'quest') continue
      const quote = toCents(resalePrice(listing.price, shop.resale_percent))
      let best: { id: string; modifier: number; purchase: number; profit: number } | null = null
      for (const id of seen) {
        const modifier = modifierOf(shop, id)
        const purchase = toCents(modifiedPrice(listing.price, modifier))
        const profit = quote - purchase
        if (profit > 0 && (!best || profit > best.profit)) best = { id, modifier, purchase, profit }
      }
      if (!best) continue
      const exposure = exposureOf(shop, seen)
      const character = ctx.characters.find((c) => c.id === best!.id)!
      out.push({
        rule: 'M1',
        severity: severityOf('M1', exposure),
        exposure,
        subject: `shop:${shop.id}|listing:${listing.id}`,
        fingerprint: fingerprintOf({
          p: listing.price,
          m: 100 + best.modifier,
          r: shop.resale_percent,
          mode: shop.mode,
        }),
        text: 'M1',
        alt: true,
        params: {
          item: definition.name,
          shop: shop.name,
          character: character.name,
          priceGp: listing.price,
          modifier: best.modifier,
          resale: shop.resale_percent,
          purchaseGp: gp(best.purchase),
          quoteGp: gp(quote),
          profitGp: gp(best.profit),
          stock: listing.stock ?? -1,
          fixResale: Math.max(0, Math.floor(100 + best.modifier)),
        },
      })
    }
  }
  return out
}

const worst = (a: Exposure, b: Exposure): Exposure =>
  a === 'none' || b === 'none' ? 'none' : a === 'low' || b === 'low' ? 'low' : 'full'

/** The base a shop quotes a resale from: its own listing of the item (hidden included), else the DM value. */
function resaleBase(ctx: Context, shop: SnapshotShop, definitionId: string) {
  const own = (ctx.listingsByShop.get(shop.id) ?? []).find(
    (listing) => listing.definition_id === definitionId,
  )
  return own ? own.price : (ctx.definitions.get(definitionId)?.value_gp ?? 0)
}

/** M2: buy in one shop, sell to another that quotes more. Best pair per item. */
export function m2(ctx: Context): RawFinding[] {
  const out: RawFinding[] = []
  const sellers = ctx.snapshot.shops.filter((shop) => shop.is_open && shop.resale_percent > 0)
  if (sellers.length === 0) return out
  for (const [definitionId, listings] of ctx.listingsByDefinition) {
    const definition = ctx.definitions.get(definitionId)
    if (!definition || definition.category === 'quest') continue
    let best: {
      listing: SnapshotListing
      seller: SnapshotShop
      characterId: string
      modifier: number
      purchase: number
      quote: number
      profit: number
    } | null = null
    for (const listing of listings) {
      const buyer = ctx.shops.get(listing.shop_id)!
      if (!buyer.is_open) continue
      const buyers = listingAudience(listing, ctx.audience.get(buyer.id)!)
      if (buyers.size === 0) continue
      for (const seller of sellers) {
        if (seller.id === buyer.id) continue
        const base = resaleBase(ctx, seller, definitionId)
        const quote = toCents(resalePrice(base, seller.resale_percent))
        if (quote <= 0) continue
        const sellerSees = ctx.audience.get(seller.id)!
        for (const id of buyers) {
          if (!sellerSees.has(id)) continue
          const modifier = modifierOf(buyer, id)
          const purchase = toCents(modifiedPrice(listing.price, modifier))
          const profit = quote - purchase
          if (profit > 0 && (!best || profit > best.profit))
            best = { listing, seller, characterId: id, modifier, purchase, quote, profit }
        }
      }
    }
    if (!best) continue
    const buyer = ctx.shops.get(best.listing.shop_id)!
    const exposure = worst(
      exposureOf(buyer, ctx.audience.get(buyer.id)!),
      exposureOf(best.seller, ctx.audience.get(best.seller.id)!),
    )
    const character = ctx.characters.find((c) => c.id === best!.characterId)!
    const limited = best.listing.stock !== null
    const raise = Math.ceil((best.quote * 100) / Math.max(1, 100 + best.modifier)) / 100
    const sellerBase = resaleBase(ctx, best.seller, definitionId)
    out.push({
      rule: 'M2',
      severity: severityOf('M2', exposure),
      exposure,
      subject: `item:${definitionId}`,
      fingerprint: fingerprintOf({
        a: best.listing.price,
        m: 100 + best.modifier,
        q: gp(best.quote),
        sa: buyer.id,
        sb: best.seller.id,
      }),
      text: 'M2',
      alt: true,
      params: {
        item: definition.name,
        shopA: buyer.name,
        shopB: best.seller.name,
        character: character.name,
        priceGp: best.listing.price,
        modifier: best.modifier,
        purchaseGp: gp(best.purchase),
        quoteGp: gp(best.quote),
        profitGp: gp(best.profit),
        stock: best.listing.stock ?? -1,
        ...(limited ? { maxGp: gp(best.profit) * best.listing.stock! } : {}),
        fixPriceGp: raise,
        fixResale:
          sellerBase > 0 ? Math.max(0, Math.floor((best.purchase / toCents(sellerBase)) * 100)) : 0,
      },
    })
  }
  return out
}

/** M3: a consumable that gives supplies for far less than the SRD price of rations. */
export function m3(ctx: Context): RawFinding[] {
  const out: RawFinding[] = []
  const floor = (rationGp * ctx.charter.price_index) / 4
  for (const shop of ctx.snapshot.shops) {
    const audience = ctx.audience.get(shop.id)!
    for (const listing of ctx.listingsByShop.get(shop.id) ?? []) {
      const definition = ctx.definitions.get(listing.definition_id)
      if (!definition || definition.category !== 'consumable') continue
      const units = (definition.properties.rations ?? 0) + (definition.properties.water ?? 0)
      if (units <= 0) continue
      const each = listing.price / units
      if (each >= floor) continue
      const seen = listingAudience(listing, audience)
      if (seen.size === 0) continue
      const exposure = exposureOf(shop, seen)
      out.push({
        rule: 'M3',
        severity: severityOf('M3', exposure),
        exposure,
        subject: `shop:${shop.id}|listing:${listing.id}`,
        fingerprint: fingerprintOf({ p: listing.price, u: units }),
        text: 'M3',
        alt: false,
        params: {
          item: definition.name,
          shop: shop.name,
          priceGp: listing.price,
          units,
          eachGp: Math.round(each * 1000) / 1000,
          rationGp: rationGp * ctx.charter.price_index,
          fixPriceGp: Math.round(units * rationGp * ctx.charter.price_index * 100) / 100,
        },
      })
    }
  }
  return out
}
