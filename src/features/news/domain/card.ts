import { deliveryLeft, type NewsRow, type NewsRowOf, type NewsSummary } from './news'

export type LootCardContext = {
  /** Players only: not the DM, not the DM's Player preview, not the table display. */
  player: boolean
  /** Never interrupt a turn: no card while combat is live for this Player. */
  combatLive: boolean
  online: boolean
}

/** Whether entering the campaign should look for a loot card at all (N4). */
export const lootCardWanted = (summary: NewsSummary | undefined, context: LootCardContext) =>
  context.player && context.online && !context.combatLive && (summary?.cards ?? 0) > 0

export type LootCard = {
  /** The newest loot the card shows, with its first item's picture. */
  row: NewsRowOf<'item_received'>
  /** Everything else waiting for a card: "y 2 cosas más". */
  more: number
  /** Rows the card stands for; closing it marks them shown (and seen), at most 20. */
  ids: string[]
}

const cardIdsMax = 20
const itemCount = (row: NewsRowOf<'item_received'>) => {
  const left = deliveryLeft(row)
  return left.items.length + left.unlisted
}

/**
 * The loot card shows once, for loot that arrived before this app start (what arrives while the
 * app is open gets the notice instead). Undone loot never shows.
 */
export function pickLootCard(rows: readonly NewsRow[], appStartedAt: number): LootCard | null {
  const waiting = rows
    .filter(
      (row): row is NewsRowOf<'item_received'> =>
        row.kind === 'item_received' &&
        row.card_pending &&
        !row.undone &&
        deliveryLeft(row).items.length > 0 &&
        Date.parse(row.created_at) < appStartedAt,
    )
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  const [row, ...rest] = waiting
  if (!row) return null
  return {
    row,
    more: itemCount(row) - 1 + rest.reduce((sum, other) => sum + itemCount(other), 0),
    ids: waiting.slice(0, cardIdsMax).map((entry) => entry.id),
  }
}
