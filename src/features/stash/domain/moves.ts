import { localizedName } from '@/shared/lib/translations'
import type { StashMove } from './stash'

/** A copy's own name, or the item's in the reader's language. */
export const movedName = (item: NonNullable<StashMove['item']>, language: string) =>
  item.custom_name?.trim() || localizedName(item, language)

/** Rows of one request about the same thing read as one. */
export function joinMoves(moves: readonly StashMove[]): StashMove[] {
  const rows = new Map<string, StashMove>()
  for (const move of moves) {
    const key = JSON.stringify([
      move.group_id,
      move.kind,
      move.item?.definition_id,
      move.item?.custom_name,
      move.who?.character_id,
    ])
    const row = rows.get(key)
    if (row && move.quantity !== null)
      rows.set(key, {
        ...row,
        quantity: (row.quantity ?? 0) + move.quantity,
        returnable: row.returnable + move.returnable,
      })
    else if (!row) rows.set(key, move)
  }
  return [...rows.values()]
}

/** Who did it: the DM, the reader or another person. */
const keys = {
  took: { dm: 'stash.move.tookDm', me: 'stash.move.tookMe', other: 'stash.move.took' },
  left: { dm: 'stash.move.leftDm', me: 'stash.move.leftMe', other: 'stash.move.left' },
  returned: {
    dm: 'stash.move.returned',
    me: 'stash.move.returnedMe',
    other: 'stash.move.returned',
  },
  loot: { dm: 'stash.move.loot', me: 'stash.move.loot', other: 'stash.move.loot' },
  removed: { dm: 'stash.move.removed', me: 'stash.move.removed', other: 'stash.move.removed' },
  gold_in: { dm: 'stash.move.goldInDm', me: 'stash.move.goldInMe', other: 'stash.move.goldIn' },
  gold_out: { dm: 'stash.move.goldOutDm', me: 'stash.move.goldOutMe', other: 'stash.move.goldOut' },
  gold_loot: {
    dm: 'stash.move.goldLoot',
    me: 'stash.move.goldLoot',
    other: 'stash.move.goldLoot',
  },
  shared: { dm: 'stash.move.sharedDm', me: 'stash.move.sharedMe', other: 'stash.move.shared' },
  sold: { dm: 'stash.move.sold', me: 'stash.move.soldMe', other: 'stash.move.sold' },
  sold_back: {
    dm: 'stash.move.soldBack',
    me: 'stash.move.soldBackMe',
    other: 'stash.move.soldBack',
  },
} as const
type Keys = typeof keys
export type StashMoveKey =
  | { [Kind in keyof Keys]: Keys[Kind][keyof Keys[Kind]] }[keyof Keys]
  | 'stash.move.tookDmMe'
  | 'stash.move.tookDmGone'

/** The sentence of a movement. `names` are the words for whoever has no name to show. */
export function moveText(
  move: StashMove,
  names: { dm: string; someone: string; item: string },
): { key: StashMoveKey; values: { dm: string; who: string; item: string; people: number } } {
  const values = {
    dm: move.by_dm || names.dm,
    who: move.who?.name ?? names.someone,
    item: names.item,
    people: move.people ?? 0,
  }
  const byDm = move.by_dm !== false
  if (byDm && move.kind === 'took' && !move.who) return { key: 'stash.move.tookDmGone', values }
  if (byDm && move.kind === 'took' && move.who?.me) return { key: 'stash.move.tookDmMe', values }
  // Without a character it was the DM's own: nobody's things were passed here.
  if (byDm && move.kind === 'left' && !move.who) return { key: 'stash.move.loot', values }
  return { key: keys[move.kind][byDm ? 'dm' : move.who?.me ? 'me' : 'other'], values }
}

const day = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`

/** "hoy, 21:40", "ayer, 22:05" or "el 16 dic, 22:05". */
export function moveWhen(at: string, now: number, language: string) {
  const when = new Date(at)
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const values = {
    time: when.toLocaleTimeString(language, { hour: 'numeric', minute: '2-digit' }),
    date: when.toLocaleDateString(language, { day: 'numeric', month: 'short' }),
  }
  if (day(when) === day(new Date(now))) return { key: 'stash.when.today', values } as const
  if (day(when) === day(yesterday)) return { key: 'stash.when.yesterday', values } as const
  return { key: 'stash.when.day', values } as const
}
