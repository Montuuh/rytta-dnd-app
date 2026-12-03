import { z } from 'zod'
import { analyze, type Analysis } from './engine'
import type { Finding } from './findings'
import { rarityBand, referencePrice } from './reference'
import {
  rarityKeys,
  type Definition,
  type RarityKey,
  type Snapshot,
  type SnapshotListing,
  type SnapshotShop,
} from './snapshot'

/**
 * RYT-209: a fix is a typed action `apply_economy_fix` accepts (docs/economy-design.md 7.5).
 * Every action carries the revision the DM saw; a modifier carries the percent it expects.
 * Everything here is pure: the sheet previews with `applyActions`, which re-runs the engine.
 */
const uuid = z.string().min(1)
const gp = z.number().finite().min(0).max(100_000_000)

export const fixActionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('listing'),
    listing_id: uuid,
    revision: z.number().int().min(0),
    price: gp.optional(),
    stock: z.number().int().min(0).max(9999).nullable().optional(),
  }),
  z.object({
    kind: z.literal('shop'),
    shop_id: uuid,
    revision: z.number().int().min(0),
    resale_percent: z.number().int().min(0).max(100).optional(),
    mode: z.enum(['auto', 'approval']).optional(),
  }),
  z.object({
    kind: z.literal('item'),
    definition_id: uuid,
    revision: z.number().int().min(0),
    value_gp: gp.nullable().optional(),
    rarity: z.enum(rarityKeys).optional(),
  }),
  z.object({
    kind: z.literal('modifier'),
    shop_id: uuid,
    character_id: uuid,
    expected_percent: z.number().int().min(-100).max(100),
    percent: z.number().int().min(-100).max(100),
  }),
])
export type FixAction = z.infer<typeof fixActionSchema>

/** What the server answers: the rows it changed, and the inverse actions Undo sends back. */
export const fixResultSchema = z.object({
  applied: z.array(
    z.object({
      kind: z.enum(['listing', 'shop', 'item', 'modifier']),
      id: uuid,
      character_id: uuid.optional(),
      before: z.record(z.string(), z.unknown()),
      after: z.record(z.string(), z.unknown()),
    }),
  ),
  undo: z.array(fixActionSchema).min(1).max(50),
})
export type FixResult = z.infer<typeof fixResultSchema>

export type FixOptionId =
  | 'resale'
  | 'modifier'
  | 'price'
  | 'sellerResale'
  | 'align'
  | 'value'
  | 'rarity'
  | 'rarityValue'
  | 'merge'

type Named = { id: string; revision: number; name: string }
export type FixOption = {
  id: FixOptionId
  /** The rows the batch changes; empty for a merge. */
  actions: FixAction[]
  /** Merging look-alike items: the one fix that cannot be undone. */
  merge?: { source: Named; target: Named }
}

export type ChangeField = 'price' | 'stock' | 'resale' | 'mode' | 'value' | 'rarity' | 'modifier'
export type ChangeValue = string | number | null
export type Change = {
  kind: FixAction['kind']
  field: ChangeField
  /** The item, shop or character the row is about, and where (shop) when it adds meaning. */
  subject: string
  where: string | null
  before: ChangeValue
  after: ChangeValue
}

const tokens = /(shop|listing|item):([a-z0-9-]+)/g

/** The ids a finding's subject names, by kind. */
export function subjectIds(subject: string) {
  const found: Record<'shop' | 'listing' | 'item', string[]> = { shop: [], listing: [], item: [] }
  for (const [, kind, id] of subject.matchAll(tokens))
    found[kind as 'shop' | 'listing' | 'item'].push(id!)
  return found
}

const cents = (value: number) => Math.round(value * 100) / 100

/** The snapshot as the actions leave it: revisions move by one, a modifier at 0 disappears. */
export function applyActions(snapshot: Snapshot, actions: FixAction[]): Snapshot {
  let next = snapshot
  for (const action of actions) {
    if (action.kind === 'listing')
      next = {
        ...next,
        listings: next.listings.map((listing) =>
          listing.id === action.listing_id
            ? {
                ...listing,
                ...(action.price !== undefined ? { price: action.price } : {}),
                ...(action.stock !== undefined ? { stock: action.stock } : {}),
                revision: listing.revision + 1,
              }
            : listing,
        ),
      }
    else if (action.kind === 'shop')
      next = {
        ...next,
        shops: next.shops.map((shop) =>
          shop.id === action.shop_id
            ? {
                ...shop,
                ...(action.resale_percent !== undefined
                  ? { resale_percent: action.resale_percent }
                  : {}),
                ...(action.mode ? { mode: action.mode } : {}),
                revision: shop.revision + 1,
              }
            : shop,
        ),
      }
    else if (action.kind === 'item')
      next = {
        ...next,
        definitions: next.definitions.map((definition) =>
          definition.id === action.definition_id
            ? {
                ...definition,
                ...(action.value_gp !== undefined ? { value_gp: action.value_gp } : {}),
                ...(action.rarity ? { rarity: action.rarity } : {}),
                revision: definition.revision + 1,
              }
            : definition,
        ),
      }
    else
      next = {
        ...next,
        shops: next.shops.map((shop) =>
          shop.id === action.shop_id
            ? {
                ...shop,
                modifiers: [
                  ...shop.modifiers.filter((m) => m.character_id !== action.character_id),
                  ...(action.percent === 0
                    ? []
                    : [{ character_id: action.character_id, percent: action.percent }]),
                ],
              }
            : shop,
        ),
      }
  }
  return next
}

/** The snapshot after merging `source` into `target`: its listings and holdings move over. */
export function applyMerge(snapshot: Snapshot, sourceId: string, targetId: string): Snapshot {
  return {
    ...snapshot,
    definitions: snapshot.definitions.filter((definition) => definition.id !== sourceId),
    listings: snapshot.listings.map((listing) =>
      listing.definition_id === sourceId ? { ...listing, definition_id: targetId } : listing,
    ),
    holdings: snapshot.holdings.map((holding) =>
      holding.definition_id === sourceId ? { ...holding, definition_id: targetId } : holding,
    ),
  }
}

/** Every value an action changes, as the sheet's before and after rows. */
export function changesOf(snapshot: Snapshot, actions: FixAction[]): Change[] {
  const definitions = new Map(snapshot.definitions.map((d) => [d.id, d]))
  const shops = new Map(snapshot.shops.map((s) => [s.id, s]))
  const listings = new Map(snapshot.listings.map((l) => [l.id, l]))
  const characters = new Map(snapshot.characters.map((c) => [c.id, c]))
  const out: Change[] = []
  for (const action of actions) {
    if (action.kind === 'listing') {
      const listing = listings.get(action.listing_id)
      if (!listing) continue
      const subject = definitions.get(listing.definition_id)?.name ?? ''
      const where = shops.get(listing.shop_id)?.name ?? null
      if (action.price !== undefined && action.price !== listing.price)
        out.push({
          kind: 'listing',
          field: 'price',
          subject,
          where,
          before: listing.price,
          after: action.price,
        })
      if (action.stock !== undefined && action.stock !== listing.stock)
        out.push({
          kind: 'listing',
          field: 'stock',
          subject,
          where,
          before: listing.stock,
          after: action.stock,
        })
    } else if (action.kind === 'shop') {
      const shop = shops.get(action.shop_id)
      if (!shop) continue
      if (action.resale_percent !== undefined && action.resale_percent !== shop.resale_percent)
        out.push({
          kind: 'shop',
          field: 'resale',
          subject: shop.name,
          where: null,
          before: shop.resale_percent,
          after: action.resale_percent,
        })
      if (action.mode && action.mode !== shop.mode)
        out.push({
          kind: 'shop',
          field: 'mode',
          subject: shop.name,
          where: null,
          before: shop.mode,
          after: action.mode,
        })
    } else if (action.kind === 'item') {
      const definition = definitions.get(action.definition_id)
      if (!definition) continue
      if (action.value_gp !== undefined && action.value_gp !== definition.value_gp)
        out.push({
          kind: 'item',
          field: 'value',
          subject: definition.name,
          where: null,
          before: definition.value_gp,
          after: action.value_gp,
        })
      if (action.rarity && action.rarity !== definition.rarity)
        out.push({
          kind: 'item',
          field: 'rarity',
          subject: definition.name,
          where: null,
          before: definition.rarity,
          after: action.rarity,
        })
    } else {
      out.push({
        kind: 'modifier',
        field: 'modifier',
        subject: characters.get(action.character_id)?.name ?? '',
        where: shops.get(action.shop_id)?.name ?? null,
        before: action.expected_percent,
        after: action.percent,
      })
    }
  }
  return out
}

export type Preview = {
  /** Findings the DM has open now that the change makes disappear, the chosen one first. */
  resolved: Finding[]
  /** Findings the change would raise: shown before applying, so a fix never hides a new problem. */
  appeared: Finding[]
}

/** Re-runs the engine on the snapshot as the actions (or the merge) would leave it. */
export function previewFix(
  snapshot: Snapshot,
  current: Analysis,
  option: Pick<FixOption, 'actions' | 'merge'>,
  target?: Finding,
): Preview {
  const changed = option.merge
    ? applyMerge(snapshot, option.merge.source.id, option.merge.target.id)
    : applyActions(snapshot, option.actions)
  const after = analyze(changed)
  const still = new Set(after.open.map((finding) => finding.key))
  const before = new Set(current.open.map((finding) => finding.key))
  const resolved = current.open
    .filter((finding) => !still.has(finding.key))
    .sort((a, b) => Number(b.key === target?.key) - Number(a.key === target?.key))
  const appeared = after.open.filter((finding) => !before.has(finding.key))
  return { resolved, appeared }
}

const listingActionFor = (listing: SnapshotListing, price: number): FixAction => ({
  kind: 'listing',
  listing_id: listing.id,
  revision: listing.revision,
  price: cents(price),
})
const itemValueAction = (definition: Definition, value: number): FixAction => ({
  kind: 'item',
  definition_id: definition.id,
  revision: definition.revision,
  value_gp: cents(value),
})

/** The value of an item and every listing outside its rarity's band, set to the reference. */
function referenceActions(
  snapshot: Snapshot,
  definition: Definition,
  charterBases: Snapshot['pack_bases'],
): FixAction[] {
  const reference = referencePrice(definition, snapshot.charter, charterBases)
  if (reference.gp === null || reference.gp <= 0 || definition.rarity === 'artifact') return []
  const band = rarityBand(definition.rarity, definition)
  const outside = (price: number) => price < band.low || price > band.high
  const actions: FixAction[] = []
  if (definition.value_gp !== null && definition.value_gp > 0 && outside(definition.value_gp))
    actions.push(itemValueAction(definition, reference.gp))
  for (const listing of snapshot.listings)
    if (listing.definition_id === definition.id && listing.price > 0 && outside(listing.price))
      actions.push(listingActionFor(listing, reference.gp))
  return actions
}

/** The rarity whose band holds a price, nearest to the item's own rarity first. */
function rarityFor(definition: Definition, price: number): RarityKey | null {
  const candidates = (['common', 'uncommon', 'rare', 'very_rare', 'legendary'] as const)
    .filter((rarity) => rarity !== definition.rarity)
    .filter((rarity) => {
      const band = rarityBand(rarity, definition)
      return price >= band.low && price <= band.high
    })
  return candidates[0] ?? null
}

const byName = <T extends { name: string }>(rows: T[], name: unknown) =>
  typeof name === 'string' ? rows.filter((row) => row.name === name) : []

/** The options a finding offers (before they are checked against the engine), main fix first. */
function candidates(snapshot: Snapshot, finding: Finding): FixOption[] {
  const ids = subjectIds(finding.subject)
  const params = finding.params
  const definitions = new Map(snapshot.definitions.map((d) => [d.id, d]))
  const shop = (id?: string) => snapshot.shops.find((s) => s.id === id)
  const out: FixOption[] = []
  const shopAction = (target: SnapshotShop, patch: Partial<FixAction>): FixAction =>
    ({ kind: 'shop', shop_id: target.id, revision: target.revision, ...patch }) as FixAction

  switch (finding.rule) {
    case 'M1': {
      const target = shop(ids.shop[0])
      if (!target) break
      const fixResale = Number(params.fixResale)
      if (Number.isFinite(fixResale) && fixResale < target.resale_percent)
        out.push({ id: 'resale', actions: [shopAction(target, { resale_percent: fixResale })] })
      const character = byName(snapshot.characters, params.character)[0]
      if (character) {
        const current = target.modifiers.find((m) => m.character_id === character.id)?.percent ?? 0
        const raised = Math.min(100, Math.max(-100, target.resale_percent - 100))
        if (raised > current)
          out.push({
            id: 'modifier',
            actions: [
              {
                kind: 'modifier',
                shop_id: target.id,
                character_id: character.id,
                expected_percent: current,
                percent: raised,
              },
            ],
          })
      }
      break
    }
    case 'M2': {
      const price = Number(params.fixPriceGp)
      const buyer = byName(snapshot.shops, params.shopA)
      const sellers = byName(snapshot.shops, params.shopB)
      const listing = snapshot.listings.find(
        (l) =>
          l.definition_id === ids.item[0] &&
          buyer.some((s) => s.id === l.shop_id) &&
          l.price === Number(params.priceGp),
      )
      if (listing && price > listing.price)
        out.push({ id: 'price', actions: [listingActionFor(listing, price)] })
      const seller = sellers[0]
      const fixResale = Number(params.fixResale)
      if (seller && Number.isFinite(fixResale) && fixResale < seller.resale_percent)
        out.push({
          id: 'sellerResale',
          actions: [shopAction(seller, { resale_percent: fixResale })],
        })
      break
    }
    case 'M3': {
      const listing = snapshot.listings.find((l) => l.id === ids.listing[0])
      const price = Number(params.fixPriceGp)
      if (listing && price > listing.price)
        out.push({ id: 'price', actions: [listingActionFor(listing, price)] })
      break
    }
    case 'C1': {
      const price = Number(params.fixPriceGp)
      if (!(price > 0)) break
      const actions = snapshot.listings
        .filter((l) => l.definition_id === ids.item[0] && l.price > 0 && l.price !== cents(price))
        .map((l) => listingActionFor(l, price))
        .slice(0, 50)
      if (actions.length > 0) out.push({ id: 'align', actions })
      break
    }
    case 'C2': {
      const definition = definitions.get(ids.item[0]!)
      if (!definition) break
      const actions = referenceActions(snapshot, definition, snapshot.pack_bases)
      if (actions.length > 0) out.push({ id: 'value', actions: actions.slice(0, 50) })
      const rarity = rarityFor(definition, Number(params.priceGp))
      if (rarity)
        out.push({
          id: 'rarity',
          actions: [
            {
              kind: 'item',
              definition_id: definition.id,
              revision: definition.revision,
              rarity,
            },
          ],
        })
      break
    }
    case 'C3': {
      const definition = definitions.get(ids.item[0]!)
      const implied = params.impliedRarity
      if (!definition || typeof implied !== 'string') break
      const rarity = implied as RarityKey
      out.push({
        id: 'rarity',
        actions: [
          { kind: 'item', definition_id: definition.id, revision: definition.revision, rarity },
        ],
      })
      // Raising the rarity can leave the price behind: the second way moves the price with it.
      const moved = { ...definition, rarity }
      const follow = referenceActions(
        {
          ...snapshot,
          definitions: snapshot.definitions.map((d) => (d.id === moved.id ? moved : d)),
        },
        moved,
        snapshot.pack_bases,
      )
      if (follow.length > 0) {
        const [first, ...rest] = follow
        const own = first?.kind === 'item' && first.definition_id === definition.id
        const head: FixAction = {
          kind: 'item',
          definition_id: definition.id,
          revision: definition.revision,
          rarity,
          ...(own && first.kind === 'item' ? { value_gp: first.value_gp } : {}),
        }
        out.push({
          id: 'rarityValue',
          actions: [head, ...(own ? rest : follow)].slice(0, 50),
        })
      }
      break
    }
    case 'C4': {
      const definition = definitions.get(ids.item[0]!)
      const price = Number(params.fixPriceGp)
      if (definition && price > 0 && price !== definition.value_gp)
        out.push({ id: 'value', actions: [itemValueAction(definition, price)] })
      break
    }
    case 'C5': {
      const [a, b] = ids.item.map((id) => definitions.get(id))
      if (!a || !b) break
      const price = Number(params.fixPriceGp)
      const actions = [a, b]
        .filter((d) => d.value_gp !== price)
        .map((d) => itemValueAction(d, price))
      if (price > 0 && actions.length > 0) out.push({ id: 'align', actions })
      // The target keeps the most use: the item with more listings and holdings; a tie keeps the first.
      const usage = (d: Definition) =>
        snapshot.listings.filter((l) => l.definition_id === d.id).length +
        snapshot.holdings.filter((h) => h.definition_id === d.id).length
      const [target, source] = usage(b) > usage(a) ? [b, a] : [a, b]
      const named = (d: Definition): Named => ({ id: d.id, revision: d.revision, name: d.name })
      out.push({
        id: 'merge',
        actions: [],
        merge: { source: named(source), target: named(target) },
      })
      break
    }
    default:
      break
  }
  return out
}

/**
 * The fixes a finding offers: only the ones the engine confirms make it disappear, fewest new
 * findings first (so the main fix is the cleanest one), a merge after any tie.
 */
export function fixOptions(snapshot: Snapshot, current: Analysis, finding: Finding): FixOption[] {
  if (finding.acknowledged) return []
  return candidates(snapshot, finding)
    .map((option, index) => ({
      option,
      index,
      preview: previewFix(snapshot, current, option, finding),
    }))
    .filter(({ preview }) => preview.resolved.some((f) => f.key === finding.key))
    .sort(
      (a, b) =>
        a.preview.appeared.length - b.preview.appeared.length ||
        // The irreversible merge is never the default while a reversible fix ties with it.
        Number(!!a.option.merge) - Number(!!b.option.merge) ||
        a.index - b.index,
    )
    .map(({ option }) => option)
}
