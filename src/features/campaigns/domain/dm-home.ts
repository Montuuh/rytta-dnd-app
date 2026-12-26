import { z } from 'zod'

/** RYT-255: what get_dm_home answers, read by the campaign's DM only. */
const count = z.number().int().min(0)
export const dmHomeOrderSchema = z.object({
  id: z.uuid(),
  created_at: z.string(),
  kind: z.enum(['purchase', 'sale']),
  shop_id: z.uuid(),
  character_id: z.uuid().nullable(),
  character_name: z.string().max(100).nullable(),
  shop_name: z.string().max(200),
  /** At the listed prices, in gold. */
  total: z.number().min(0),
  line_count: count,
  /** The first line's item name; null for an order with no lines. */
  first_item: z.string().max(200).nullable(),
  /** The first item's {en|es: {name, description}}, for the reader's language. */
  first_item_translations: z.unknown().nullable().optional(),
  /** A line carries a price the Player offered instead of the listed one (R7). */
  offered: z.boolean(),
})
export type DmHomeOrder = z.infer<typeof dmHomeOrderSchema>

/** The facts "Prepara tu mesa" is worked out from, for every campaign (M9). */
export const dmHomePrepSchema = z.object({
  /** The campaign was created with the start flow (a `created` start record). */
  recorded: z.boolean(),
  hidden: z.boolean(),
  /** Active Player members. */
  players: count,
  storeroom_live: count,
  encounters: count,
  session_started: z.boolean(),
})
export type DmHomePrep = z.infer<typeof dmHomePrepSchema>

export const dmHomeSchema = z.object({
  /** The five oldest pending orders. */
  orders: z.array(dmHomeOrderSchema).max(50),
  orders_pending: count,
  proposals_pending: count,
  invitations_pending: count,
  unlinked_players: count,
  prep: dmHomePrepSchema,
})
export type DmHome = z.infer<typeof dmHomeSchema>

// ---------------------------------------------------------------------------------------------
// "Te esperan": one list, by kind and then by age.

/** How each kind is settled: `place` in the row (R2), or a `link` to where it is handled. */
export type WaitingRow =
  | { key: string; kind: 'join'; settle: 'place'; id: string; name: string; at: string }
  | {
      key: string
      kind: 'rest'
      settle: 'place'
      id: string
      restKind: 'short' | 'long'
      requester: string | null
      /** R3: votes in favour out of the characters who can vote. */
      yes: number
      voters: number
      at: string
    }
  | { key: string; kind: 'order'; settle: 'place'; order: DmHomeOrder }
  /** R7: an offered price is never approved from the row. */
  | { key: string; kind: 'offer'; settle: 'link'; order: DmHomeOrder }
  | {
      key: string
      kind: 'more-orders' | 'proposals' | 'invitations' | 'treasury' | 'below' | 'unlinked'
      settle: 'link'
      count: number
    }
export type WaitingKind = WaitingRow['kind']

export const waitingKinds = [
  'join',
  'rest',
  'order',
  'offer',
  'more-orders',
  'proposals',
  'invitations',
  'treasury',
  'below',
  'unlinked',
] as const satisfies readonly WaitingKind[]

export type WaitingRest = {
  id: string
  kind: 'short' | 'long'
  requester: string | null
  yes: number
  voters: number
  at: string
}
export type WaitingInput = {
  /** Those `dmNow` leaves to "Te esperan". */
  joins: readonly { id: string; name: string; at: string }[]
  rest: WaitingRest | null
  /** Null while get_dm_home has not answered (or failed): its rows are left out. */
  home: DmHome | null
  /** Null while the treasury alerts load or when they fail: no row is better than a wrong count. */
  treasury: number | null
  belowPartyLevel: number
}

const ageOf = (row: WaitingRow) =>
  row.kind === 'order' || row.kind === 'offer' ? row.order.created_at : 'at' in row ? row.at : ''

/** The rows of "Te esperan", in order; an empty list draws no block. */
export function waitingRows(input: WaitingInput): WaitingRow[] {
  const rows: WaitingRow[] = []
  for (const join of input.joins)
    rows.push({ key: `join:${join.id}`, kind: 'join', settle: 'place', ...join })
  if (input.rest) {
    const { kind, ...rest } = input.rest
    rows.push({ key: `rest:${rest.id}`, kind: 'rest', settle: 'place', restKind: kind, ...rest })
  }
  const counted = (
    kind: 'more-orders' | 'proposals' | 'invitations' | 'treasury' | 'below' | 'unlinked',
    value: number | null,
  ) => {
    if (value && value > 0) rows.push({ key: kind, kind, settle: 'link', count: value })
  }
  const home = input.home
  if (home) {
    for (const order of home.orders)
      rows.push(
        order.offered
          ? { key: `order:${order.id}`, kind: 'offer', settle: 'link', order }
          : { key: `order:${order.id}`, kind: 'order', settle: 'place', order },
      )
    counted('more-orders', home.orders_pending - home.orders.length)
    counted('proposals', home.proposals_pending)
    counted('invitations', home.invitations_pending)
  }
  counted('treasury', input.treasury)
  counted('below', input.belowPartyLevel)
  if (home) counted('unlinked', home.unlinked_players)
  const rank = (row: WaitingRow) => waitingKinds.indexOf(row.kind)
  return rows.sort(
    (a, b) => rank(a) - rank(b) || ageOf(a).localeCompare(ageOf(b)) || a.key.localeCompare(b.key),
  )
}

// ---------------------------------------------------------------------------------------------
// R2: a row settled in place shows its result at once; nothing is sent for five seconds, and
// "Deshacer" in that time cancels it. Leaving the page sends what is held (plan §9: a tab closed
// inside the window may drop it, which leaves the request pending and visible again).

export const heldCommitMs = 5_000

export type HeldDecision =
  | { kind: 'join'; accept: boolean }
  | { kind: 'rest'; grant: boolean }
  | { kind: 'order'; approve: boolean }

/** `gone`: another DM settled it first ("Ya lo resolvió otro DM"). */
export type HeldFailure = 'gone' | 'offline' | 'unavailable'

export type HeldEntry =
  | { phase: 'held'; decision: HeldDecision; until: number }
  | { phase: 'sending'; decision: HeldDecision }
  | { phase: 'done'; decision: HeldDecision }
  | { phase: 'failed'; decision: HeldDecision; reason: HeldFailure }

export type HeldState = Readonly<Record<string, HeldEntry>>

export type HeldAction =
  | { type: 'settle'; key: string; decision: HeldDecision; now: number }
  | { type: 'undo'; key: string }
  /** The window passed for every entry due at `now`. */
  | { type: 'due'; now: number }
  /** The page is left: everything held goes now. */
  | { type: 'flush' }
  | { type: 'sent'; key: string }
  | { type: 'failed'; key: string; reason: HeldFailure }
  | { type: 'retry'; key: string }
  /** Done entries whose row the server no longer lists are forgotten. */
  | { type: 'prune'; present: readonly string[] }

const without = (state: HeldState, key: string) => {
  const next = { ...state }
  delete next[key]
  return next
}

export function heldReducer(state: HeldState, action: HeldAction): HeldState {
  switch (action.type) {
    case 'settle':
      // A double tap, or a tap on a row already on its way, changes nothing.
      if (state[action.key]) return state
      return {
        ...state,
        [action.key]: {
          phase: 'held',
          decision: action.decision,
          until: action.now + heldCommitMs,
        },
      }
    case 'undo':
      return state[action.key]?.phase === 'held' ? without(state, action.key) : state
    case 'due':
    case 'flush': {
      let changed = false
      const next: Record<string, HeldEntry> = { ...state }
      for (const [key, entry] of Object.entries(state))
        if (entry.phase === 'held' && (action.type === 'flush' || entry.until <= action.now)) {
          next[key] = { phase: 'sending', decision: entry.decision }
          changed = true
        }
      return changed ? next : state
    }
    case 'sent': {
      const entry = state[action.key]
      return entry?.phase === 'sending'
        ? { ...state, [action.key]: { phase: 'done', decision: entry.decision } }
        : state
    }
    case 'failed': {
      const entry = state[action.key]
      return entry?.phase === 'sending'
        ? {
            ...state,
            [action.key]: { phase: 'failed', decision: entry.decision, reason: action.reason },
          }
        : state
    }
    case 'retry': {
      const entry = state[action.key]
      // Nothing can be done again about a request another DM settled.
      return entry?.phase === 'failed' && entry.reason !== 'gone'
        ? { ...state, [action.key]: { phase: 'sending', decision: entry.decision } }
        : state
    }
    case 'prune': {
      const present = new Set(action.present)
      const gone = Object.entries(state).filter(
        ([key, entry]) => entry.phase === 'done' && !present.has(key),
      )
      if (gone.length === 0) return state
      let next = state
      for (const [key] of gone) next = without(next, key)
      return next
    }
  }
}

/** Entries the reducer just moved to `sending`: the caller sends each one once. */
export function newlySending(before: HeldState, after: HeldState) {
  return Object.entries(after).flatMap(([key, entry]) =>
    entry.phase === 'sending' && before[key]?.phase !== 'sending'
      ? [{ key, decision: entry.decision }]
      : [],
  )
}

/** When the next held entry falls due, or null when nothing is held. */
export function nextDue(state: HeldState): number | null {
  const times = Object.values(state).flatMap((entry) =>
    entry.phase === 'held' ? [entry.until] : [],
  )
  return times.length ? Math.min(...times) : null
}

/**
 * A framework-free driver of the reducer: one timer for the earliest due entry. The landing's
 * hook (S5) wraps it, calls `flush` on `pagehide` and on unmount, and renders `state`.
 */
export function createHeldCommits(options: {
  send: (key: string, decision: HeldDecision) => Promise<void>
  /** Maps a failure of `send` to what the row says. */
  reason: (error: unknown) => HeldFailure
  onChange: (state: HeldState) => void
  now?: () => number
}) {
  const clock = options.now ?? Date.now
  let state: HeldState = {}
  let timer: ReturnType<typeof setTimeout> | null = null

  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = null
    const due = nextDue(state)
    if (due !== null)
      timer = setTimeout(() => dispatch({ type: 'due', now: clock() }), Math.max(0, due - clock()))
  }
  const dispatch = (action: HeldAction) => {
    const before = state
    state = heldReducer(state, action)
    if (state === before) return
    schedule()
    options.onChange(state)
    for (const { key, decision } of newlySending(before, state))
      options.send(key, decision).then(
        () => dispatch({ type: 'sent', key }),
        (error: unknown) => dispatch({ type: 'failed', key, reason: options.reason(error) }),
      )
  }
  return {
    settle: (key: string, decision: HeldDecision) =>
      dispatch({ type: 'settle', key, decision, now: clock() }),
    undo: (key: string) => dispatch({ type: 'undo', key }),
    retry: (key: string) => dispatch({ type: 'retry', key }),
    flush: () => dispatch({ type: 'flush' }),
    prune: (present: readonly string[]) => dispatch({ type: 'prune', present }),
    state: () => state,
    dispose: () => {
      if (timer) clearTimeout(timer)
      timer = null
    },
  }
}
