import { magicDue, magicRarities, tierCeiling, tierLevels, tierOf, wealthBand } from '../curves'
import { listingAudience, median, type Context } from '../context'
import { fingerprintOf, severityOf, type RawFinding } from '../findings'
import { isMagic, rarityRank } from '../reference'

const round1 = (value: number) => Math.round(value * 10) / 10

/** D1: a purse outside the band for the party level. */
export function d1(ctx: Context): RawFinding[] {
  if (ctx.level === null) return []
  const band = wealthBand(ctx.level, ctx.charter)
  const out: RawFinding[] = []
  for (const character of ctx.active) {
    const wealth = ctx.wealth.get(character.id) ?? 0
    const above = wealth > band.high
    if (!above && wealth >= band.low) continue
    const far = wealth > band.high * band.factor || wealth < band.low / band.factor
    out.push({
      rule: 'D1',
      severity: severityOf('D1', 'none', far),
      exposure: 'none',
      subject: `char:${character.id}`,
      fingerprint: fingerprintOf({ w: wealth, t: band.target, l: String(ctx.level) }),
      text: above ? 'D1.above' : 'D1.below',
      alt: false,
      params: {
        character: character.name,
        wealthGp: Math.round(wealth),
        lowGp: Math.round(band.low),
        highGp: Math.round(band.high),
        targetGp: Math.round(band.target),
        times: round1(wealth / band.target),
        gapGp: Math.round(band.target - wealth),
        level: ctx.level,
      },
    })
  }
  return out
}

/** D2: one character holds more than half of the party's purse or of its magic. */
export function d2(ctx: Context): RawFinding[] {
  if (ctx.active.length < 3) return []
  const out: RawFinding[] = []
  const wealths = ctx.active.map((c) => ({ c, v: ctx.wealth.get(c.id) ?? 0 }))
  const magics = ctx.active.map((c) => ({ c, v: ctx.magicHeld.get(c.id) ?? 0 }))
  const sets = [
    { kind: 'wealth' as const, rows: wealths, floor: 200 },
    { kind: 'magic' as const, rows: magics, floor: 3 },
  ]
  for (const { kind, rows, floor } of sets) {
    const total = rows.reduce((sum, row) => sum + row.v, 0)
    if (total < floor) continue
    const top = rows.reduce((a, b) => (b.v > a.v ? b : a))
    const share = top.v / total
    if (share <= 0.5) continue
    out.push({
      rule: 'D2',
      severity: severityOf('D2', 'none', share > 0.75),
      exposure: 'none',
      subject: `char:${top.c.id}|${kind}`,
      fingerprint: fingerprintOf({ s: Math.round(share * 100), t: total }),
      text: kind === 'wealth' ? 'D2.wealth' : 'D2.magic',
      alt: false,
      params: {
        character: top.c.name,
        share: Math.round(share * 100),
        amountGp: Math.round(top.v),
        totalGp: Math.round(total),
        count: top.v,
        total,
      },
    })
  }
  return out
}

/** The holder of what lies in the group's stash. */
const inStash = 'stash'

/** The magic the active characters and their stash hold, by rarity (dm and shop stacks only). */
export function magicByRarity(ctx: Context) {
  const held: Record<string, number> = {}
  const holders = new Map<string, string>()
  const activeIds = new Set(ctx.active.map((c) => c.id))
  // The stash goes last: an item that somebody also carries names that person.
  const holdings = [
    ...ctx.snapshot.holdings.filter((holding) => activeIds.has(holding.character_id)),
    ...(ctx.snapshot.stash?.holdings ?? []).map((holding) => ({
      ...holding,
      character_id: inStash,
    })),
  ]
  for (const holding of holdings) {
    if (holding.source === 'player') continue
    const definition = ctx.definitions.get(holding.definition_id)
    if (!definition || !isMagic(definition)) continue
    held[definition.rarity] = (held[definition.rarity] ?? 0) + holding.quantity
    if (!holders.has(definition.id)) holders.set(definition.id, holding.character_id)
  }
  return { held, holders }
}

/** D3: more magic than the tier allots, or an item two rarities above the tier. */
export function d3(ctx: Context): RawFinding[] {
  if (ctx.level === null || ctx.active.length === 0) return []
  const tier = tierOf(ctx.level)
  const due = magicDue(tier, ctx.charter, ctx.active.length)
  const { held, holders } = magicByRarity(ctx)
  const out: RawFinding[] = []
  const [from, to] = tierLevels[tier]
  for (const rarity of magicRarities) {
    const count = held[rarity] ?? 0
    if (count <= due[rarity]) continue
    out.push({
      rule: 'D3',
      severity: severityOf('D3', 'none', count - due[rarity] >= 2 && count >= due[rarity] * 2),
      exposure: 'none',
      subject: `tier:${tier}|rarity:${rarity}`,
      fingerprint: fingerprintOf({ h: count, d: due[rarity] }),
      text: 'D3.count',
      alt: false,
      params: { rarity, held: count, due: due[rarity], over: count - due[rarity], from, to },
    })
  }
  const ceiling = rarityRank(tierCeiling[tier])
  for (const [definitionId, holder] of holders) {
    const definition = ctx.definitions.get(definitionId)!
    const gap = rarityRank(definition.rarity) - ceiling
    if (gap < 2) continue
    out.push({
      rule: 'D3',
      severity: severityOf('D3', 'none', gap >= 3),
      exposure: 'none',
      subject: `item:${definitionId}`,
      fingerprint: fingerprintOf({ r: definition.rarity, l: String(tier) }),
      text: holder === inStash ? 'D3.stash' : 'D3.item',
      alt: false,
      params: {
        item: definition.name,
        rarity: definition.rarity,
        character: ctx.characters.find((c) => c.id === holder)?.name ?? '',
        level: ctx.level,
      },
    })
  }
  return out
}

/** The visible listings of open shops: [price, rarity rank of magic, shop]. */
function visibleListings(ctx: Context) {
  const rows: { price: number; shopId: string; rank: number; magic: boolean }[] = []
  for (const shop of ctx.snapshot.shops) {
    if (!shop.is_open) continue
    for (const listing of ctx.listingsByShop.get(shop.id) ?? []) {
      if (listingAudience(listing, ctx.audience.get(shop.id)!).size === 0) continue
      const definition = ctx.definitions.get(listing.definition_id)
      rows.push({
        price: listing.price,
        shopId: shop.id,
        rank: definition ? rarityRank(definition.rarity) : 0,
        magic: !!definition && isMagic(definition),
      })
    }
  }
  return rows
}

/** D4: nothing to spend on: the purse dwarfs every listing, or no shop sells the tier's rarity. */
export function d4(ctx: Context): RawFinding[] {
  const listings = visibleListings(ctx)
  if (ctx.active.length === 0 || listings.length === 0) return []
  const out: RawFinding[] = []
  const purse = median(ctx.active.map((c) => c.gold))
  const dearest = Math.max(...listings.map((row) => row.price))
  if (dearest > 0 && purse > dearest * 5)
    out.push({
      rule: 'D4',
      severity: severityOf('D4', 'none'),
      exposure: 'none',
      subject: 'party:rich',
      fingerprint: fingerprintOf({ p: purse, d: dearest }),
      text: 'D4.rich',
      alt: false,
      params: {
        purseGp: Math.round(purse),
        dearestGp: dearest,
        times: Math.floor(purse / dearest),
      },
    })
  if (ctx.level !== null) {
    const tier = tierOf(ctx.level)
    const ceiling = tierCeiling[tier]
    if (
      rarityRank(ceiling) > 0 &&
      !listings.some((row) => row.magic && row.rank >= rarityRank(ceiling))
    )
      out.push({
        rule: 'D4',
        severity: severityOf('D4', 'none'),
        exposure: 'none',
        subject: `party:tier-${tier}`,
        fingerprint: fingerprintOf({ r: ceiling }),
        text: 'D4.tier',
        alt: false,
        params: { rarity: ceiling, level: ctx.level },
      })
  }
  return out
}

/** D5: the median purse cannot pay the cheapest listing of a shop the party sees. */
export function d5(ctx: Context): RawFinding[] {
  if (ctx.active.length === 0) return []
  const purse = median(ctx.active.map((c) => c.gold))
  const out: RawFinding[] = []
  for (const shop of ctx.snapshot.shops) {
    if (!shop.is_open) continue
    const prices = (ctx.listingsByShop.get(shop.id) ?? [])
      .filter((l) => l.price > 0 && listingAudience(l, ctx.audience.get(shop.id)!).size > 0)
      .map((l) => l.price)
    if (prices.length === 0) continue
    const cheapest = Math.min(...prices)
    if (purse >= cheapest) continue
    out.push({
      rule: 'D5',
      severity: severityOf('D5', 'none'),
      exposure: 'none',
      subject: `shop:${shop.id}|reach`,
      fingerprint: fingerprintOf({ p: purse, c: cheapest }),
      text: 'D5',
      alt: false,
      params: { shop: shop.name, purseGp: Math.round(purse * 100) / 100, cheapestGp: cheapest },
    })
  }
  return out
}

/** D6: a purse that rose across the last three level-ups without a single purchase. */
export function d6(ctx: Context): RawFinding[] {
  const history = [...ctx.snapshot.level_history].sort((a, b) => a.at.localeCompare(b.at)).slice(-3)
  if (history.length < 3) return []
  const out: RawFinding[] = []
  for (const character of ctx.active) {
    const rows = history.map((entry) =>
      entry.purses.find((purse) => purse.character_id === character.id),
    )
    if (rows.some((row) => !row || row.gold === null || row.purchases > 0)) continue
    const golds = rows.map((row) => row!.gold!)
    if (!(golds[0]! < golds[1]! && golds[1]! < golds[2]!)) continue
    out.push({
      rule: 'D6',
      severity: severityOf('D6', 'none'),
      exposure: 'none',
      subject: `char:${character.id}|hoard`,
      fingerprint: fingerprintOf({ g: golds[2]! }),
      text: 'D6',
      alt: false,
      params: {
        character: character.name,
        fromGp: Math.round(golds[0]!),
        toGp: Math.round(golds[2]!),
        levels: history.length,
      },
    })
  }
  return out
}
