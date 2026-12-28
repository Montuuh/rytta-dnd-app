import { z } from 'zod'
import type { LootAllocation, LootGold } from '@/features/inventory'
import { roundGp } from '@/shared/lib/money'

/** RYT-273: what the DM is about to hand out. Each line is a thing, how many and for whom. */

/** The group's stash as a destination, beside the characters' ids. */
export const toStash = 'stash'

const thing = z.union([
  // From the storeroom: as many as wanted.
  z.object({ item: z.uuid() }),
  // Something the stash has, by the key of its pile (`StashThing.key`).
  z.object({ pile: z.string().min(1) }),
])
export type CartThing = z.infer<typeof thing>

const amounts = z.record(z.string(), z.number().positive())
export const cartSchema = z.object({
  lines: z
    .array(z.object({ to: z.string().min(1), quantity: z.number().int().positive(), thing }))
    .max(1000),
  /** New gold, by destination. */
  gold: amounts,
  /** Gold out of the stash's purse, by character. */
  purse: amounts,
  reason: z.string().max(200),
  /** What the new gold settles; the journal keeps it as a reward. */
  pays: z
    .object({
      questId: z.string().nullable(),
      encounterId: z.string().nullable(),
      promiseId: z.string().nullable(),
    })
    .nullable(),
})
export type Cart = z.infer<typeof cartSchema>
export type CartLine = Cart['lines'][number]
export type GoldSource = 'gold' | 'purse'

export const emptyCart: Cart = { lines: [], gold: {}, purse: {}, reason: '', pays: null }

export const mostUnits = 1000
export const mostAllocations = 100

export const sameThing = (a: CartThing, b: CartThing) =>
  'item' in a ? 'item' in b && a.item === b.item : 'pile' in b && a.pile === b.pile

export const unitsOf = (cart: Cart) => cart.lines.reduce((sum, line) => sum + line.quantity, 0)
export const sumOf = (gold: Record<string, number>) =>
  roundGp(Object.values(gold).reduce((sum, amount) => sum + amount, 0))
export const goldIn = (cart: Cart) => roundGp(sumOf(cart.gold) + sumOf(cart.purse))
export const isEmpty = (cart: Cart) => cart.lines.length === 0 && goldIn(cart) === 0

/** How many of a thing are in the cart, for anybody. */
export const inCart = (cart: Cart, what: CartThing) =>
  cart.lines.reduce((sum, line) => sum + (sameThing(line.thing, what) ? line.quantity : 0), 0)

/** One quantity for one destination; 0 takes the line out. */
export function setUnits(cart: Cart, what: CartThing, to: string, quantity: number): Cart {
  const mine = (line: CartLine) => line.to === to && sameThing(line.thing, what)
  if (quantity <= 0) return { ...cart, lines: cart.lines.filter((line) => !mine(line)) }
  return cart.lines.some(mine)
    ? { ...cart, lines: cart.lines.map((line) => (mine(line) ? { ...line, quantity } : line)) }
    : { ...cart, lines: [...cart.lines, { to, quantity, thing: what }] }
}
const unitsFor = (cart: Cart, what: CartThing, to: string) =>
  cart.lines.find((line) => line.to === to && sameThing(line.thing, what))?.quantity ?? 0

/** So many more for each destination, never over what one destination takes. */
export const addUnits = (cart: Cart, what: CartThing, to: readonly string[], quantity = 1) =>
  to.reduce(
    (next, one) =>
      setUnits(next, what, one, Math.min(mostUnits, unitsFor(next, what, one) + quantity)),
    cart,
  )

/** A batch saved before: what it had joins what is already there. */
export const addBatch = (cart: Cart, saved: readonly LootAllocation[]) =>
  saved.reduce(
    (next, entry) =>
      addUnits(
        next,
        { item: entry.definition_id },
        ['stash' in entry ? toStash : entry.character_id],
        entry.quantity,
      ),
    cart,
  )

/** The stash stands for nobody in particular: a face takes its place, and the last one gives it back. */
export const nextRecipients = (faces: readonly string[]) =>
  faces.length > 0 ? [...faces] : [toStash]

/** Whole gold in equal parts, and what does not divide apart. */
export function split(total: number, people: number) {
  const each = people > 0 ? Math.floor(total / people) : 0
  return { each, rest: roundGp(total - each * people) }
}
/** A total between some people. What does not divide is for the stash, or stays in its purse. */
export function shareOut(
  total: number,
  among: readonly string[],
  source: GoldSource,
): Record<string, number> {
  const { each, rest } = split(total, among.length)
  const parts: Record<string, number> = {}
  if (each > 0) for (const id of among) parts[id] = each
  if (rest > 0 && source === 'gold') parts[toStash] = roundGp((parts[toStash] ?? 0) + rest)
  return parts
}

export const setGold = (
  cart: Cart,
  source: GoldSource,
  gold: Record<string, number>,
  told?: Pick<Cart, 'reason' | 'pays'>,
): Cart => {
  const kept = Object.fromEntries(Object.entries(gold).filter(([, amount]) => amount > 0))
  const next = { ...cart, [source]: kept, ...told }
  // A reason or a promise without gold says nothing.
  return {
    ...next,
    reason: goldIn(next) > 0 ? next.reason : '',
    pays: sumOf(next.gold) > 0 ? next.pays : null,
  }
}

export type Owned<T> = {
  to: string
  person: T | null
  lines: CartLine[]
  gold: number
  purse: number
}
/** The cart as it is said at the table: the stash first, then each person with what is theirs. */
export function byPerson<T extends { id: string }>(cart: Cart, people: readonly T[]): Owned<T>[] {
  const known = [toStash, ...people.map((person) => person.id)]
  const asked = [
    ...cart.lines.map((line) => line.to),
    ...Object.keys(cart.gold),
    ...Object.keys(cart.purse),
  ]
  const others = [...new Set(asked)].filter((to) => !known.includes(to))
  return [...known, ...others]
    .map((to) => ({
      to,
      person: people.find((person) => person.id === to) ?? null,
      lines: cart.lines.filter((line) => line.to === to),
      gold: cart.gold[to] ?? 0,
      purse: cart.purse[to] ?? 0,
    }))
    .filter((own) => own.lines.length > 0 || own.gold > 0 || own.purse > 0)
}

/** What there is now, to know what of the cart can still be handed out. */
export type World = {
  items: ReadonlySet<string>
  people: ReadonlySet<string>
  /** How many the stash has of each pile. */
  piles: ReadonlyMap<string, number>
  purse: number
}
/** The cart with what is still possible of it; the same object when nothing changed. */
export function fitted(cart: Cart, world: World): Cart {
  const left = new Map(world.piles)
  const here = (to: string) => to === toStash || world.people.has(to)
  const lines = cart.lines.flatMap((line) => {
    if (!here(line.to)) return []
    if ('item' in line.thing) return world.items.has(line.thing.item) ? [line] : []
    const { pile } = line.thing
    const quantity = Math.min(line.quantity, left.get(pile) ?? 0)
    left.set(pile, (left.get(pile) ?? 0) - quantity)
    if (quantity === 0 || line.to === toStash) return []
    return [quantity === line.quantity ? line : { ...line, quantity }]
  })
  const present = (gold: Record<string, number>) =>
    Object.fromEntries(Object.entries(gold).filter(([to]) => here(to)))
  const gold = present(cart.gold)
  // The purse reaches the first ones; whoever it does not reach gets nothing, never a part unasked.
  let coins = world.purse
  const purse = Object.fromEntries(
    Object.entries(present(cart.purse)).filter(([, amount]) => {
      if (amount > coins) return false
      coins = roundGp(coins - amount)
      return true
    }),
  )
  const same =
    lines.length === cart.lines.length &&
    lines.every((line, place) => line === cart.lines[place]) &&
    Object.keys(gold).length === Object.keys(cart.gold).length &&
    Object.keys(purse).length === Object.keys(cart.purse).length
  if (same) return cart
  return setGold(setGold({ ...cart, lines }, 'gold', gold), 'purse', purse)
}

/** Gold being written for the cart, which waits while the DM looks at something else. */
export type Writing = {
  among: string[]
  total: number | null
  /** What was there for others when a total came asked for: it is not lost for it. */
  base: Record<string, number>
  amounts: Record<string, number | null>
  reason: string | null
  pays: Cart['pays']
}
/**
 * What is written and not in the cart yet: how much more it is, or 0 when something in the cart would
 * change or go. Null when both say the same.
 */
export function unsent(writing: Writing | undefined, inCart: Record<string, number>) {
  if (!writing) return null
  const parts = [...new Set([...Object.keys(writing.amounts), ...Object.keys(inCart)])].map((to) =>
    roundGp((writing.amounts[to] ?? 0) - (inCart[to] ?? 0)),
  )
  if (parts.every((part) => part === 0)) return null
  return parts.some((part) => part < 0) ? 0 : roundGp(parts.reduce((sum, part) => sum + part, 0))
}
export const sumOfParts = (a: Record<string, number>, b: Record<string, number>) =>
  Object.entries(b).reduce(
    (all, [to, amount]) => ({ ...all, [to]: roundGp((all[to] ?? 0) + amount) }),
    a,
  )

export type Taken = { lot_id: string; quantity: number }
export type CartAllocation =
  (LootAllocation & { revision: number }) | ({ character_id: string } & Taken)

/**
 * What is sent. A pile of the stash is made of lots, which are handed out in the order `lotsOf` gives them;
 * two people of the same pile never count the same unit.
 */
export function allocationsOf(
  cart: Cart,
  revisionOf: (item: string) => number,
  lotsOf: (pile: string) => readonly Taken[],
): CartAllocation[] {
  const left = new Map<string, Taken[]>()
  return cart.lines.flatMap(({ to, quantity, thing: what }): CartAllocation[] => {
    if ('item' in what) {
      const units = { definition_id: what.item, quantity, revision: revisionOf(what.item) }
      return [to === toStash ? { stash: true, ...units } : { character_id: to, ...units }]
    }
    const lots = left.get(what.pile) ?? lotsOf(what.pile).map((lot) => ({ ...lot }))
    left.set(what.pile, lots)
    let missing = quantity
    return lots.flatMap((lot) => {
      const taken = Math.min(missing, lot.quantity)
      missing -= taken
      lot.quantity -= taken
      return taken > 0 ? [{ character_id: to, lot_id: lot.lot_id, quantity: taken }] : []
    })
  })
}

const linesOf = (gold: Record<string, number>) =>
  Object.entries(gold)
    .filter(([to]) => to !== toStash)
    .map(([character_id, amount]) => ({ character_id, amount }))

export function goldOf(cart: Cart): LootGold | null {
  if (goldIn(cart) === 0) return null
  const lines = linesOf(cart.gold)
  const from_stash = linesOf(cart.purse)
  const reason = cart.reason.trim()
  const { pays } = cart
  return {
    ...(lines.length > 0 ? { lines } : {}),
    ...(cart.gold[toStash] ? { stash: cart.gold[toStash] } : {}),
    ...(from_stash.length > 0 ? { from_stash } : {}),
    ...(reason ? { reason } : {}),
    ...(pays
      ? {
          award: true as const,
          ...(pays.questId ? { quest_id: pays.questId } : {}),
          ...(pays.encounterId ? { encounter_id: pays.encounterId } : {}),
          ...(pays.promiseId ? { promise_id: pays.promiseId } : {}),
        }
      : {}),
  }
}

/** Only new gold: what the journal can take back whole. */
export const canUndo = (cart: Cart) =>
  cart.lines.length === 0 && sumOf(cart.purse) === 0 && sumOf(cart.gold) > 0
