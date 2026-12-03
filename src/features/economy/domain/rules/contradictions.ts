import { toleranceFactor } from '../curves'
import type { Context } from '../context'
import { fingerprintOf, severityOf, type RawFinding } from '../findings'
import {
  bonusOf,
  consumableFactor,
  impliedRarity,
  isMagic,
  isSpellScroll,
  rarityBand,
  rarityRank,
  rarityValue,
} from '../reference'
import type { Definition, RarityKey, Tolerance } from '../snapshot'

/** How far apart one item's prices in different shops may be before C1 speaks. */
const spreadLimit: Record<Tolerance, number> = { strict: 1.25, normal: 1.5, loose: 2.5 }

const round2 = (value: number) => Math.round(value * 100) / 100

const live = (definition: Definition | undefined): definition is Definition =>
  !!definition && !definition.archived

/** C1: one item listed in several shops at prices the tolerance does not explain. */
export function c1(ctx: Context): RawFinding[] {
  const out: RawFinding[] = []
  const limit = spreadLimit[ctx.charter.tolerance]
  for (const [definitionId, listings] of ctx.listingsByDefinition) {
    const definition = ctx.definitions.get(definitionId)
    if (!live(definition)) continue
    const priced = listings
      .filter((listing) => listing.price > 0)
      .sort((a, b) => a.price - b.price || a.id.localeCompare(b.id))
    const shopsUsed = new Set(priced.map((listing) => listing.shop_id))
    if (shopsUsed.size < 2) continue
    const low = priced[0]!
    const high = priced[priced.length - 1]!
    if (low.shop_id === high.shop_id || high.price / low.price <= limit) continue
    const reference = ctx.references.get(definitionId)?.gp
    const middle = priced[Math.floor(priced.length / 2)]!.price
    out.push({
      rule: 'C1',
      severity: severityOf('C1', 'none'),
      exposure: 'none',
      subject: `item:${definitionId}`,
      fingerprint: fingerprintOf({ lo: low.price, hi: high.price }),
      text: 'C1',
      alt: true,
      params: {
        item: definition.name,
        shopLow: ctx.shops.get(low.shop_id)!.name,
        lowGp: low.price,
        shopHigh: ctx.shops.get(high.shop_id)!.name,
        highGp: high.price,
        times: round2(high.price / low.price),
        fixPriceGp: reference ?? middle,
      },
    })
  }
  return out
}

/** The prices an item carries: the DM's value and every listing, as [price, where]. */
function pricesOf(ctx: Context, definition: Definition) {
  const prices: { gp: number; shop: string | null }[] = []
  if (definition.value_gp && definition.value_gp > 0)
    prices.push({ gp: definition.value_gp, shop: null })
  for (const listing of ctx.listingsByDefinition.get(definition.id) ?? [])
    if (listing.price > 0)
      prices.push({ gp: listing.price, shop: ctx.shops.get(listing.shop_id)!.name })
  return prices
}

/** C2: a magic item priced outside the band of its rarity. */
export function c2(ctx: Context): RawFinding[] {
  const out: RawFinding[] = []
  for (const definition of ctx.snapshot.definitions) {
    if (!live(definition) || !isMagic(definition) || definition.rarity === 'artifact') continue
    const band = rarityBand(definition.rarity, definition)
    const outside = pricesOf(ctx, definition)
      .filter((price) => price.gp < band.low || price.gp > band.high)
      // Furthest from the band first, on a log scale; the DM's own value wins a tie.
      .sort(
        (a, b) =>
          Math.abs(Math.log(b.gp / (b.gp < band.low ? band.low : band.high))) -
            Math.abs(Math.log(a.gp / (a.gp < band.low ? band.low : band.high))) ||
          (a.shop === null ? -1 : 1),
      )[0]
    if (!outside) continue
    const reference = ctx.references.get(definition.id)!
    const below = outside.gp < band.low
    out.push({
      rule: 'C2',
      severity: severityOf('C2', 'none'),
      exposure: 'none',
      subject: `item:${definition.id}`,
      fingerprint: fingerprintOf({ p: outside.gp, r: definition.rarity }),
      text: below ? 'C2.low' : 'C2.high',
      alt: false,
      mark: { definitionId: definition.id, gp: outside.gp, label: definition.name },
      params: {
        item: definition.name,
        priceGp: outside.gp,
        where: outside.shop ?? '',
        rarity: definition.rarity,
        lowGp: Math.round(band.low),
        highGp: Math.round(band.high),
        refGp: reference.gp ?? 0,
        rarityGp: reference.rarityGp ?? 0,
        ...(reference.baseGp
          ? { baseGp: reference.baseGp, baseName: reference.baseName ?? '' }
          : {}),
      },
    })
  }
  return out
}

/** C3: the bonuses the properties carry imply a rarer item than the one marked. */
export function c3(ctx: Context): RawFinding[] {
  const out: RawFinding[] = []
  for (const definition of ctx.snapshot.definitions) {
    if (!live(definition)) continue
    const implied = impliedRarity(definition)
    if (!implied || rarityRank(implied) <= rarityRank(definition.rarity)) continue
    const price = definition.value_gp ?? ctx.references.get(definition.id)?.gp ?? 0
    out.push({
      rule: 'C3',
      severity: severityOf('C3', 'none'),
      exposure: 'none',
      subject: `item:${definition.id}`,
      fingerprint: fingerprintOf({ b: bonusOf(definition) + 1, r: definition.rarity }),
      text: 'C3',
      alt: false,
      ...(price > 0
        ? { mark: { definitionId: definition.id, gp: price, label: definition.name } }
        : {}),
      params: {
        item: definition.name,
        bonus: bonusOf(definition),
        rarity: definition.rarity,
        impliedRarity: implied,
      },
    })
  }
  return out
}

const sqrt2 = Math.SQRT2

/** C4: a consumable priced like the permanent item, or a permanent item priced like a consumable. */
export function c4(ctx: Context): RawFinding[] {
  const out: RawFinding[] = []
  for (const definition of ctx.snapshot.definitions) {
    if (!live(definition) || !isMagic(definition)) continue
    if (definition.rarity === 'artifact' || !definition.value_gp || definition.value_gp <= 0)
      continue
    const permanentGp = rarityValue[definition.rarity as Exclude<RarityKey, 'artifact'>]
    const price = definition.value_gp
    const band = rarityBand(definition.rarity, definition)
    if (price < band.low || price > band.high) continue // C2 speaks first
    const consumable = definition.category === 'consumable' && !isSpellScroll(definition)
    const halfGp = permanentGp * 0.5
    if (consumable && price > permanentGp / sqrt2 && price <= permanentGp * sqrt2)
      out.push(c4Finding(definition, 'C4.consumable', price, permanentGp, halfGp, halfGp))
    else if (
      !consumable &&
      consumableFactor(definition) === 1 &&
      definition.category !== 'treasure' &&
      price >= halfGp / sqrt2 &&
      price < permanentGp / sqrt2 &&
      definition.category !== 'quest'
    )
      out.push(c4Finding(definition, 'C4.permanent', price, permanentGp, halfGp, permanentGp))
  }
  void ctx
  return out
}

function c4Finding(
  definition: Definition,
  text: 'C4.consumable' | 'C4.permanent',
  price: number,
  permanentGp: number,
  halfGp: number,
  fixGp: number,
): RawFinding {
  return {
    rule: 'C4',
    severity: severityOf('C4', 'none'),
    exposure: 'none',
    subject: `item:${definition.id}`,
    fingerprint: fingerprintOf({ p: price, r: definition.rarity }),
    text,
    alt: false,
    mark: { definitionId: definition.id, gp: price, label: definition.name },
    params: {
      item: definition.name,
      priceGp: price,
      rarity: definition.rarity,
      permanentGp,
      consumableGp: halfGp,
      fixPriceGp: fixGp,
    },
  }
}

const normalise = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')

/** C5: two live definitions that read the same in one language but carry far-apart values. */
export function c5(ctx: Context): RawFinding[] {
  const groups = new Map<string, Definition[]>()
  for (const definition of ctx.snapshot.definitions) {
    if (!live(definition) || definition.category === 'quest') continue
    const names: [string, string | undefined][] = [
      ['own', definition.name],
      ['en', (definition.translations as { en?: { name?: string } } | null | undefined)?.en?.name],
      ['es', (definition.translations as { es?: { name?: string } } | null | undefined)?.es?.name],
    ]
    for (const [language, name] of names) {
      const normalised = name ? normalise(name) : ''
      if (!normalised) continue
      const key = `${language === 'own' ? 'x' : language}:${normalised}`
      const list = groups.get(key) ?? []
      if (!list.includes(definition)) groups.set(key, [...list, definition])
    }
  }
  const out = new Map<string, RawFinding>()
  const limit = toleranceFactor[ctx.charter.tolerance]
  for (const group of groups.values()) {
    const valued = group.filter((definition) => (definition.value_gp ?? 0) > 0)
    for (let i = 0; i < valued.length; i++)
      for (let j = i + 1; j < valued.length; j++) {
        const [a, b] = [valued[i]!, valued[j]!].sort((x, y) => x.id.localeCompare(y.id))
        const [low, high] = [a!, b!].sort((x, y) => x.value_gp! - y.value_gp!)
        if (high!.value_gp! / low!.value_gp! < limit) continue
        const subject = `item:${a!.id}|item:${b!.id}`
        if (out.has(subject)) continue
        out.set(subject, {
          rule: 'C5',
          severity: severityOf('C5', 'none'),
          exposure: 'none',
          subject,
          fingerprint: fingerprintOf({ lo: low!.value_gp!, hi: high!.value_gp! }),
          text: 'C5',
          alt: true,
          params: {
            item: a!.name,
            otherItem: b!.name,
            lowGp: low!.value_gp!,
            highGp: high!.value_gp!,
            fixPriceGp: high!.value_gp!,
          },
        })
      }
  }
  return [...out.values()]
}
