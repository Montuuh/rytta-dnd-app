import { clampLevel } from './curves'
import type { Exposure } from './findings'
import { isMagic, referencePrice, type Reference } from './reference'
import type {
  Charter,
  Definition,
  Snapshot,
  SnapshotCharacter,
  SnapshotListing,
  SnapshotShop,
} from './snapshot'

/** What every rule reads, indexed once per analysis. */
export type Context = {
  snapshot: Snapshot
  charter: Charter
  /** The party level the rules use, and where it came from. */
  level: number | null
  levelSource: 'campaign' | 'sheets' | 'none'
  characters: SnapshotCharacter[]
  active: SnapshotCharacter[]
  definitions: Map<string, Definition>
  references: Map<string, Reference>
  shops: Map<string, SnapshotShop>
  listingsByShop: Map<string, SnapshotListing[]>
  listingsByDefinition: Map<string, SnapshotListing[]>
  /** Purse wealth per character: gold plus the reference value of non-magic holdings. */
  wealth: Map<string, number>
  /** RYT-265: the stash's worth, counted as a purse's; 0 without one. */
  stashWealth: number
  /** Magic stacks held by dm or shop per definition (Player stacks mint nothing). */
  magicHeld: Map<string, number>
  /** Characters of each shop's audience. */
  audience: Map<string, Set<string>>
}

const everyone = (characters: SnapshotCharacter[]) => new Set(characters.map((c) => c.id))

export function shopAudience(shop: SnapshotShop, characters: SnapshotCharacter[]) {
  if (shop.visibility === 'party') return everyone(characters)
  if (shop.visibility === 'selected')
    return new Set(characters.filter((c) => shop.access.includes(c.id)).map((c) => c.id))
  return new Set<string>()
}

export function listingAudience(
  listing: SnapshotListing,
  shopAudienceSet: Set<string>,
): Set<string> {
  if (listing.visibility === 'hidden') return new Set()
  if (listing.visibility === 'selected')
    return new Set([...shopAudienceSet].filter((id) => listing.access.includes(id)))
  return shopAudienceSet
}

/** How exposed a shop's listings are: automatic and open is full, approval is low, hidden is none. */
export function exposureOf(shop: SnapshotShop, audience: Set<string>): Exposure {
  if (!shop.is_open || audience.size === 0) return 'none'
  return shop.mode === 'auto' ? 'full' : 'low'
}

export const modifierOf = (shop: SnapshotShop, characterId: string) =>
  shop.modifiers.find((modifier) => modifier.character_id === characterId)?.percent ?? 0

export function buildContext(snapshot: Snapshot): Context {
  const charter = snapshot.charter
  const characters = snapshot.characters
  const active = characters.filter((c) => c.status === 'active')
  const definitions = new Map(snapshot.definitions.map((d) => [d.id, d]))
  const references = new Map(
    snapshot.definitions.map((d) => [d.id, referencePrice(d, charter, snapshot.pack_bases)]),
  )
  const shops = new Map(snapshot.shops.map((s) => [s.id, s]))
  const listingsByShop = new Map<string, SnapshotListing[]>()
  const listingsByDefinition = new Map<string, SnapshotListing[]>()
  for (const listing of snapshot.listings) {
    if (!shops.has(listing.shop_id)) continue
    listingsByShop.set(listing.shop_id, [...(listingsByShop.get(listing.shop_id) ?? []), listing])
    listingsByDefinition.set(listing.definition_id, [
      ...(listingsByDefinition.get(listing.definition_id) ?? []),
      listing,
    ])
  }
  const audience = new Map(snapshot.shops.map((s) => [s.id, shopAudience(s, characters)]))

  const unitPrice = (definition: Definition) =>
    references.get(definition.id)?.gp ?? definition.value_gp ?? 0
  const wealth = new Map(characters.map((c) => [c.id, c.gold]))
  const magicHeld = new Map<string, number>()
  for (const holding of snapshot.holdings) {
    const definition = definitions.get(holding.definition_id)
    if (!definition || definition.category === 'quest') continue
    if (isMagic(definition)) {
      if (holding.source !== 'player')
        magicHeld.set(
          holding.character_id,
          (magicHeld.get(holding.character_id) ?? 0) + holding.quantity,
        )
      continue
    }
    wealth.set(
      holding.character_id,
      (wealth.get(holding.character_id) ?? 0) + unitPrice(definition) * holding.quantity,
    )
  }
  let stashWealth = snapshot.stash?.gold ?? 0
  for (const holding of snapshot.stash?.holdings ?? []) {
    const definition = definitions.get(holding.definition_id)
    if (!definition || definition.category === 'quest' || isMagic(definition)) continue
    stashWealth += unitPrice(definition) * holding.quantity
  }

  const fromSheets = Math.max(0, ...characters.map((c) => c.level ?? 0))
  const level = snapshot.campaign.party_level
    ? clampLevel(snapshot.campaign.party_level)
    : fromSheets > 0
      ? clampLevel(fromSheets)
      : null
  return {
    snapshot,
    charter,
    level,
    levelSource: snapshot.campaign.party_level ? 'campaign' : fromSheets > 0 ? 'sheets' : 'none',
    characters,
    active,
    definitions,
    references,
    shops,
    listingsByShop,
    listingsByDefinition,
    wealth,
    stashWealth,
    magicHeld,
    audience,
  }
}

/** The middle value of a list; 0 when empty. */
export const median = (values: number[]) => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}
