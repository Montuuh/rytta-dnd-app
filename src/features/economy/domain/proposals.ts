import { magicDue, magicRarities, tierCeiling, tierOf, type MagicRarity } from './curves'
import { buildContext } from './context'
import { isMagic, rarityBand, rarityRank } from './reference'
import type { Snapshot } from './snapshot'

/**
 * RYT-209: the Forge's stock and loot proposals, checked against the charter before the DM accepts
 * them. Pure and read-only: nothing here writes. A proposal names item ids of this campaign.
 */
export type ProposalIssue =
  | {
      kind: 'allotment'
      rarity: MagicRarity
      /** Items of this rarity the proposal adds. */
      added: number
      /** What the party would hold with them, and what the charter plans for the tier. */
      count: number
      due: number
      level: number
    }
  | { kind: 'tier'; item: string; rarity: string; level: number }
  | { kind: 'band'; item: string; priceGp: number; refGp: number; high: boolean; rarity: string }

/**
 * Loot for the party: the items of each rarity it adds on top of what the active characters hold,
 * against the tier's allotment (D3), and any single item two rarities above the tier.
 */
export function checkLoot(
  snapshot: Snapshot,
  items: { itemId: string; quantity: number }[],
): ProposalIssue[] {
  const ctx = buildContext(snapshot)
  if (ctx.level === null || ctx.active.length === 0) return []
  const tier = tierOf(ctx.level)
  const due = magicDue(tier, ctx.charter, ctx.active.length)
  const ceiling = rarityRank(tierCeiling[tier])
  const held: Record<string, number> = {}
  const activeIds = new Set(ctx.active.map((c) => c.id))
  for (const holding of snapshot.holdings) {
    if (!activeIds.has(holding.character_id) || holding.source === 'player') continue
    const definition = ctx.definitions.get(holding.definition_id)
    if (definition && isMagic(definition))
      held[definition.rarity] = (held[definition.rarity] ?? 0) + holding.quantity
  }
  const added: Record<string, number> = {}
  const issues: ProposalIssue[] = []
  const flagged = new Set<string>()
  for (const { itemId, quantity } of items) {
    const definition = ctx.definitions.get(itemId)
    if (!definition || !isMagic(definition)) continue
    added[definition.rarity] = (added[definition.rarity] ?? 0) + quantity
    if (rarityRank(definition.rarity) - ceiling >= 2 && !flagged.has(definition.id)) {
      flagged.add(definition.id)
      issues.push({
        kind: 'tier',
        item: definition.name,
        rarity: definition.rarity,
        level: ctx.level,
      })
    }
  }
  const over: string[] = []
  for (const rarity of magicRarities) {
    const total = (held[rarity] ?? 0) + (added[rarity] ?? 0)
    // A proposal that adds none of a rarity is not what exceeds it.
    if ((added[rarity] ?? 0) > 0 && total > due[rarity]) {
      over.push(rarity)
      issues.push({
        kind: 'allotment',
        rarity,
        added: added[rarity] ?? 0,
        count: total,
        due: due[rarity],
        level: ctx.level,
      })
    }
  }
  // The allotment already says "too many rare items": each item repeating it would only be noise.
  return issues.filter((issue) => issue.kind !== 'tier' || !over.includes(issue.rarity))
}

/**
 * A shop's proposed stock: items whose value sits outside their rarity's band (C2, the value the
 * listing would start from) and items two rarities above the tier (D3).
 */
export function checkStock(snapshot: Snapshot, itemIds: string[]): ProposalIssue[] {
  const ctx = buildContext(snapshot)
  const issues: ProposalIssue[] = []
  const ceiling = ctx.level === null ? null : rarityRank(tierCeiling[tierOf(ctx.level)])
  for (const id of new Set(itemIds)) {
    const definition = ctx.definitions.get(id)
    if (!definition || definition.archived || !isMagic(definition)) continue
    const price = definition.value_gp ?? 0
    if (definition.rarity !== 'artifact' && price > 0) {
      const band = rarityBand(definition.rarity, definition)
      if (price < band.low || price > band.high)
        issues.push({
          kind: 'band',
          item: definition.name,
          priceGp: price,
          refGp: ctx.references.get(id)?.gp ?? 0,
          high: price > band.high,
          rarity: definition.rarity,
        })
    }
    if (ctx.level !== null && ceiling !== null && rarityRank(definition.rarity) - ceiling >= 2)
      issues.push({
        kind: 'tier',
        item: definition.name,
        rarity: definition.rarity,
        level: ctx.level,
      })
  }
  return issues
}
