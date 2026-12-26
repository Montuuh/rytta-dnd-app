import { z } from 'zod'
import type { RiverLevel, Snapshot } from './snapshot'

/** RYT-211: the gold journal, Give gold, Charge gold and promised rewards (DM only). */

export const reasonLimit = 200
export const maxGold = 100_000_000

const uuid = z.string().min(1)
const gp = z.number().finite()

export const movementKinds = [
  'purchase',
  'sale',
  'revert',
  'trade',
  'manual',
  'award',
  'charge',
  'loot',
  'undo',
  'opening',
  'unattributed',
  // RYT-247: a character's starting kit (read with list_gold_movements' with_starting).
  'starting',
  // RYT-265: gold a character put in the stash or took from it (read with with_stash).
  'stash',
] as const
export type MovementKind = (typeof movementKinds)[number]

export const promiseStatuses = ['open', 'paid', 'void'] as const
export type PromiseStatus = (typeof promiseStatuses)[number]

export const promiseSchema = z.object({
  id: uuid,
  quest_id: z.string().nullable(),
  quest_title: z.string().nullable().optional(),
  quest_status: z.string().nullable().optional(),
  encounter_id: z.string().nullable().optional(),
  gold: gp.nullable(),
  items_note: z.string().nullable().optional(),
  promised_by: z.string().nullable().optional(),
  status: z.enum(promiseStatuses),
  paid_group: z.string().nullable().optional(),
  revision: z.number().int(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
  settled_at: z.string().nullable().optional(),
})
export type RewardPromise = z.infer<typeof promiseSchema>

/** The rows of one award, charge or undo as the server returns them. */
export const goldResultSchema = z.object({
  group_id: uuid,
  kind: z.enum(['award', 'charge', 'undo']),
  reason: z.string().nullable().optional(),
  reverses_group: uuid.nullable().optional(),
  movements: z.array(
    z.object({
      id: uuid,
      character_id: uuid,
      delta: gp,
      balance_after: gp,
    }),
  ),
  promise: promiseSchema.nullable().optional(),
})
export type GoldResult = z.infer<typeof goldResultSchema>

export const movementSchema = z.object({
  id: uuid,
  character_id: uuid,
  character_name: z.string(),
  delta: gp,
  balance_after: gp,
  kind: z.enum(movementKinds),
  reason: z.string().nullable(),
  group_id: z.string().nullable(),
  reverses_group: z.string().nullable().optional(),
  order_id: z.string().nullable().optional(),
  trade_id: z.string().nullable().optional(),
  quest_id: z.string().nullable().optional(),
  encounter_id: z.string().nullable().optional(),
  promise_id: z.string().nullable().optional(),
  reconstructed: z.boolean(),
  created_at: z.string(),
  undone: z.boolean().optional(),
})
export type Movement = z.infer<typeof movementSchema>

export const movementPageSchema = z.object({
  movements: z.array(movementSchema),
  next_before: z.string().nullable(),
})
export type MovementPage = z.infer<typeof movementPageSchema>

export type { GivePrefill } from '@/shared/ui/promise-context'

// ---- Arithmetic. Money is whole cents inside; the server's floor and remainder rule is mirrored. ----

const toCents = (gold: number) => Math.round(gold * 100)
export const fromCents = (cents: number) => cents / 100
export const roundGold = (gold: number) => fromCents(toCents(gold))

export type Person = { id: string; name: string; gold: number }

/** The server splits to whole cents; the cents left over go to the first characters by name, then id. */
export function splitEvenly(total: number, people: readonly Person[]): Map<string, number> {
  const ordered = [...people].sort(
    (a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
  const cents = toCents(total)
  const out = new Map<string, number>()
  if (ordered.length === 0 || cents <= 0) return out
  const share = Math.floor(cents / ordered.length)
  const remainder = cents - share * ordered.length
  ordered.forEach((person, index) => {
    const mine = share + (index < remainder ? 1 : 0)
    if (mine > 0) out.set(person.id, fromCents(mine))
  })
  return out
}

export type GoldRow = {
  id: string
  name: string
  before: number
  /** Positive for a gift, negative for a charge. */
  delta: number
  after: number
}

export type GoldIssue =
  'nobody' | 'total' | 'amount' | 'reason' | 'tooSmall' | 'insufficient' | 'tooMany' | 'tooLarge'

export type GoldDraft = {
  direction: 'give' | 'charge'
  split: 'even' | 'each'
  total: number | null
  each: Record<string, number | null>
  selected: readonly string[]
  reason: string
}

/**
 * The purses after the movement and the first reason the action must wait, if any. A charge that
 * would leave a purse below zero lists who cannot pay (`short`): the server refuses it whole.
 */
export function planGold(draft: GoldDraft, people: readonly Person[]) {
  const chosen = people.filter((person) => draft.selected.includes(person.id))
  const sign = draft.direction === 'give' ? 1 : -1
  let amounts = new Map<string, number>()
  if (draft.split === 'even') {
    amounts = splitEvenly(draft.total ?? 0, chosen)
  } else {
    for (const person of chosen) {
      const value = draft.each[person.id]
      if (value && value > 0) amounts.set(person.id, roundGold(value))
    }
  }
  const rows: GoldRow[] = chosen.map((person) => {
    const delta = sign * (amounts.get(person.id) ?? 0)
    return {
      id: person.id,
      name: person.name,
      before: person.gold,
      delta,
      after: roundGold(person.gold + delta),
    }
  })
  const paid = rows.filter((row) => row.delta !== 0)
  const total = roundGold(paid.reduce((sum, row) => sum + Math.abs(row.delta), 0))
  const short = draft.direction === 'charge' ? paid.filter((row) => row.after < 0) : []
  let issue: GoldIssue | null = null
  if (chosen.length === 0) issue = 'nobody'
  else if (draft.split === 'even' && (draft.total ?? 0) <= 0) issue = 'total'
  else if (draft.split === 'even' && paid.length < chosen.length) issue = 'tooSmall'
  else if (draft.split === 'each' && paid.length < chosen.length) issue = 'amount'
  else if (total > maxGold) issue = 'tooLarge'
  else if (paid.length > 100) issue = 'tooMany'
  else if (!draft.reason.trim()) issue = 'reason'
  else if (short.length > 0) issue = 'insufficient'
  return { rows, paid, total, short, issue }
}

/** The payload the RPCs take, from a draft the plan accepted. */
export function goldPayload(
  draft: GoldDraft,
  rows: readonly GoldRow[],
  refs: { questId?: string | null; encounterId?: string | null; promiseId?: string | null },
) {
  const reason = draft.reason.trim()
  const extra = {
    ...(refs.questId ? { quest_id: refs.questId } : {}),
    ...(refs.encounterId ? { encounter_id: refs.encounterId } : {}),
    ...(refs.promiseId ? { promise_id: refs.promiseId } : {}),
  }
  if (draft.direction === 'give' && draft.split === 'even')
    return {
      split: 'even' as const,
      total: roundGold(draft.total ?? 0),
      characters: rows.map((row) => row.id),
      reason,
      ...extra,
    }
  const lines = rows
    .filter((row) => row.delta !== 0)
    .map((row) => ({ character_id: row.id, amount: Math.abs(row.delta) }))
  return draft.direction === 'give'
    ? { split: 'each' as const, lines, reason, ...extra }
    : { lines, reason, ...extra }
}

/** A promise the DM owes: still open while its quest is completed (what rule C6 counts). */
export const isOwed = (promise: { status: string; quest_status?: string | null }) =>
  promise.status === 'open' && promise.quest_status === 'completed'

/**
 * The river with what came to the stash from outside and left it for nowhere. Gold that moves between
 * the stash and a purse is in neither: it only changes place.
 */
export function riverOf(snapshot: Pick<Snapshot, 'river' | 'stash'>): RiverLevel[] {
  const stash = new Map((snapshot.stash?.river ?? []).map((row) => [row.from, row]))
  return (snapshot.river ?? []).map((level) => {
    const own = stash.get(level.from)
    if (!own) return level
    return {
      ...level,
      sources: {
        ...level.sources,
        loot: roundGold(level.sources.loot + own.loot),
        sale: roundGold(level.sources.sale + own.sale),
        manual_in: roundGold(level.sources.manual_in + own.manual_in),
      },
      sinks: {
        ...level.sinks,
        manual_out: roundGold(level.sinks.manual_out + own.manual_out),
      },
    }
  })
}
