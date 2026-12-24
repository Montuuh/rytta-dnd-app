import { roundGp } from '@/shared/lib/money'
import {
  deliveryLeft,
  type NewsItem,
  type NewsRow,
  type NewsRowOf,
  type NewsSummary,
  type NewsThing,
} from './news'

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

/** What several batches left in the stash, as one card tells it. */
export type StashLeft = {
  things: (Pick<NewsItem, 'name' | 'quantity'> & { thing: NewsThing | null })[]
  /** Unlisted things beyond the ones the server names. */
  more: number
  gold: number
}

export type LootCard = {
  /**
   * Exactly the rows whose things and gold the card says, at most 20: closing it marks them shown
   * (and seen), and what is marked is never told again.
   */
  ids: string[]
  /** All the gold of those rows for this person; the reason, when it is of one gift alone. */
  gold: { delta: number; reason: string | null } | null
} & (
  | {
      kind: 'mine'
      /** The newest loot the card shows, with its first item's picture. */
      row: NewsRowOf<'item_received'>
      /** Everything else of one's own waiting for a card: "y 2 cosas más". */
      more: number
      stash: StashLeft | null
    }
  | {
      kind: 'stash'
      row: NewsRowOf<'stash_left'>
      stash: StashLeft
    }
)

const cardIdsMax = 20
const isMine = (row: NewsRow) => row.kind === 'item_received'
const itemCount = (row: NewsRowOf<'item_received'>) => {
  const left = deliveryLeft(row)
  return left.items.length + left.unlisted
}
/** What was given during an absence arrives when its character is back. */
const arrivedAt = (row: NewsRow) => Date.parse(row.away ? row.updated_at : row.created_at)
const newestFirst = (a: NewsRow, b: NewsRow) => arrivedAt(b) - arrivedAt(a)

/** A row still waiting for its card, with something in it that stands. */
function waits(row: NewsRow): row is NewsRowOf<'item_received' | 'stash_left'> {
  if ((row.kind !== 'item_received' && row.kind !== 'stash_left') || !row.card_pending) return false
  const left = deliveryLeft(row)
  return !row.undone && (left.items.length > 0 || (row.kind === 'stash_left' && !!left.gold))
}

/** Gold the DM handed this person in a batch that also left something in the stash. */
const isShareOf = (stash: readonly NewsRow[], row: NewsRow): row is NewsRowOf<'gold_changed'> =>
  row.kind === 'gold_changed' &&
  row.payload.movement === 'loot' &&
  row.payload.delta > 0 &&
  !row.seen &&
  !row.undone &&
  // Rows of one batch are written at the same instant.
  stash.some((other) => other.created_at === row.created_at)

/**
 * The arrivals since `since` that ask for a card at the moment they come: what the DM left in the
 * stash, with what the same batch gave this person, and what waited for them while they were away.
 * On a screen in use they are told by the notice instead.
 */
export function liveCardIds(rows: readonly NewsRow[], since: string): string[] {
  const start = Date.parse(since)
  const fresh = rows.filter((row) => !row.seen && Date.parse(row.updated_at) > start)
  const stash: NewsRow[] = fresh.filter((row) => row.kind === 'stash_left' && waits(row))
  return fresh
    .filter(
      (row) =>
        stash.includes(row) ||
        isShareOf(stash, row) ||
        (isMine(row) &&
          waits(row) &&
          (row.away || stash.some((other) => other.created_at === row.created_at))),
    )
    .map((row) => row.id)
}

function stashLeft(rows: readonly NewsRowOf<'stash_left'>[]): StashLeft {
  const lefts = rows.map((row) => ({ row, left: deliveryLeft(row) }))
  return {
    things: lefts.flatMap(({ row, left }) =>
      left.items.map((item, at) => ({
        name: item.name,
        quantity: item.quantity,
        thing: thingOf(row, at),
      })),
    ),
    more: lefts.reduce((sum, { left }) => sum + left.unlisted, 0),
    gold: lefts.reduce((sum, { left }) => sum + (left.gold?.delta ?? 0), 0),
  }
}
/** What the server sent to paint one of the first three items. */
export const thingOf = (row: NewsRowOf<'stash_left'>, at: number): NewsThing | null =>
  row.subject?.things[at] ?? null

export type CardMoment = {
  /** When this page was loaded: a gift older than that gets its card, a later one the notice. */
  startedAt: number
  /** What was already there on entering the campaign; null before the first look. */
  since: string | null
  /** Arrivals chosen for a card when they came. */
  live: ReadonlySet<string>
}

/** The one card for everything that waits for one: this person's things first, then the stash. */
export function pickLootCard(rows: readonly NewsRow[], moment: CardMoment): LootCard | null {
  const { startedAt, since, live } = moment
  const due = (row: NewsRow) =>
    live.has(row.id) ||
    (isMine(row) && !row.away
      ? Date.parse(row.created_at) < startedAt
      : since !== null && Date.parse(row.updated_at) <= Date.parse(since))
  const waiting = rows.filter((row) => waits(row) && due(row)).sort(newestFirst)
  // Chosen first and told after, so the card cannot stand for something it leaves out.
  const told: NewsRow[] = []
  const room = () => cardIdsMax - told.length
  const mine = waiting.filter((row) => row.kind === 'item_received').slice(0, room())
  told.push(...mine)
  const stash: NewsRowOf<'stash_left'>[] = []
  for (const row of waiting) {
    if (row.kind !== 'stash_left') continue
    // This person's gold of a batch goes with it: alone it would never have a card.
    const shares = rows.filter((other) => isShareOf([row], other) && !told.includes(other))
    if (1 + shares.length > room()) break
    stash.push(row)
    told.push(row, ...shares)
  }
  const ids = told.map((row) => row.id)
  const gold = goldForYou(told)
  const left = stash.length > 0 ? stashLeft(stash) : null
  const [first] = mine
  if (first)
    return {
      kind: 'mine',
      row: first,
      more: mine.reduce((sum, row) => sum + itemCount(row), 0) - 1,
      stash: left,
      gold,
      ids,
    }
  return left && { kind: 'stash', row: stash[0]!, stash: left, gold, ids }
}

function goldForYou(told: readonly NewsRow[]): LootCard['gold'] {
  const gifts = told.flatMap((row): { delta: number; reason: string | null }[] => {
    if (row.kind === 'gold_changed') return [row.payload]
    const gold = row.kind === 'item_received' ? deliveryLeft(row).gold : null
    return gold ? [gold] : []
  })
  if (gifts.length === 0) return null
  return {
    delta: roundGp(gifts.reduce((sum, gift) => sum + gift.delta, 0)),
    reason: gifts.length === 1 ? gifts[0]!.reason : null,
  }
}
