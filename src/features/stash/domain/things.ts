import { roundGp } from '@/shared/lib/money'
import { localizedName } from '@/shared/lib/translations'
import { joinMoves } from './moves'
import type { Stash, StashLot, StashMove } from './stash'

/** What a stack of a satchel and a lot of the stash have in common. */
export type Unit = Pick<
  StashLot,
  'id' | 'quantity' | 'source' | 'custom_name' | 'image_path' | 'notes' | 'definition'
>

/** What lies on the table as one thing: units nobody can tell apart, whatever their source. */
export type Thing<T extends Unit = Unit> = {
  key: string
  definition: Unit['definition']
  custom_name: string | null
  image_path: string | null
  notes: string
  quantity: number
  lots: T[]
}
export type StashThing = Thing<StashLot>

/** A thing with its own name, picture or note is another thing: each shows its own. */
const keyOf = (unit: Unit) =>
  JSON.stringify([
    unit.definition.id,
    unit.custom_name?.trim() || null,
    unit.image_path,
    unit.notes.trim(),
  ])

export function pile<T extends Unit>(units: readonly T[]): Thing<T>[] {
  const things = new Map<string, Thing<T>>()
  for (const unit of units) {
    const key = keyOf(unit)
    const thing = things.get(key)
    if (thing) {
      thing.quantity += unit.quantity
      thing.lots.push(unit)
    } else
      things.set(key, {
        key,
        definition: unit.definition,
        custom_name: unit.custom_name?.trim() || null,
        image_path: unit.image_path,
        notes: unit.notes.trim(),
        quantity: unit.quantity,
        lots: [unit],
      })
  }
  return [...things.values()]
}

export const thingName = (thing: Pick<Thing, 'definition' | 'custom_name'>, language: string) =>
  thing.custom_name ?? localizedName(thing.definition, language)

/** Newest first, by when each thing was first laid down: a pile that grows does not move. */
export function groupLots(lots: readonly StashLot[], language: string): StashThing[] {
  const since = (thing: StashThing) =>
    Math.min(...thing.lots.map((lot) => Date.parse(lot.created_at)))
  return pile(lots).sort(
    (a, b) =>
      since(b) - since(a) || thingName(a, language).localeCompare(thingName(b, language), language),
  )
}

const sourceOrder = { dm: 0, shop: 1, player: 2 }
/** The lots `amount` units come from: what the DM gave and what was bought go first. */
export function pickLots(thing: Thing, amount: number): { lot_id: string; quantity: number }[] {
  let left = amount
  return [...thing.lots]
    .sort((a, b) => sourceOrder[a.source] - sourceOrder[b.source])
    .flatMap((lot) => {
      const quantity = Math.min(lot.quantity, left)
      left -= quantity
      return quantity > 0 ? [{ lot_id: lot.id, quantity }] : []
    })
}

/** The tile that takes the focus when `key` leaves the table: the next one still there, or the last. */
export function nextKey(before: readonly string[], after: readonly string[], key: string) {
  if (after.includes(key)) return key
  const place = before.indexOf(key)
  return (
    before.slice(place + 1).find((other) => after.includes(other)) ??
    before
      .slice(0, Math.max(place, 0))
      .reverse()
      .find((other) => after.includes(other)) ??
    null
  )
}

const recentMs = 10 * 60_000
const about = (move: StashMove, thing: Pick<Thing, 'definition' | 'custom_name'>) =>
  move.item?.definition_id === thing.definition.id &&
  (move.item.custom_name?.trim() || null) === thing.custom_name

/** The last time somebody else took from this thing, while it is recent: "Ilse cogió 2". */
export function recentBy(
  moves: readonly StashMove[],
  thing: Pick<Thing, 'definition' | 'custom_name'>,
  now: number,
): StashMove | null {
  // Units of two sources are two rows of one taking.
  const last = joinMoves(moves)
    .filter((move) => move.kind === 'took' && move.who && about(move, thing))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  return last && !last.who!.me && now - Date.parse(last.at) < recentMs ? last : null
}

/** Whole gold in equal parts; the rest stays. Null when it does not reach 1 each, or nobody is chosen. */
export function sharePlan(gold: number, chosen: number): { each: number; rest: number } | null {
  if (chosen < 1) return null
  const each = Math.floor(gold / chosen)
  return each < 1 ? null : { each, rest: roundGp(gold - each * chosen) }
}

/** The stash as one of its Players sees it, for the DM's Player view. */
export function asPlayer(stash: Stash, userId: string | null): Stash {
  const person = userId ? stash.people.find((entry) => entry.user_id === userId) : undefined
  const mine = (id: string | undefined) => id !== undefined && id === person?.character_id
  const seen = (move: StashMove): StashMove => ({
    ...move,
    who: move.who && { ...move.who, me: mine(move.who.character_id) },
    returnable: 0,
  })
  return {
    ...stash,
    dm: false,
    me: person
      ? { character_id: person.character_id, name: person.name, gold: 0, here: person.here }
      : null,
    people: stash.people
      .filter((entry) => entry.user_id !== null)
      .map(({ user_id: _user, ...entry }) => ({ ...entry, me: mine(entry.character_id) })),
    lots: stash.lots.map((lot) => ({ ...lot, definition: { ...lot.definition, value_gp: null } })),
    moves: stash.moves.map(seen),
    gold_moves: stash.gold_moves.map(seen),
  }
}
