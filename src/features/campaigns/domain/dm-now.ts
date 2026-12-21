/**
 * RYT-255: what "Ahora" shows on the DM's landing. It is the only place that decides it: the page
 * renders whatever this returns, and no condition about "Ahora" lives in JSX.
 *
 * - `encounter`: the first live encounter, or how its read stands. `turn` and `after` come from the
 *   encounter's combat state; null while that state is not known.
 * - `otherLive`: further live encounters beyond the first.
 * - `session`: the open chronicle session. `off` when there is no live layer (demo mode).
 * - `thread`: what the last session record left (next scene, reward, a shared recap).
 * - `prepShowing`: "Prepara tu mesa" is on the page.
 * - `rest`, `joins`: a rest request and the join requests. While something is live they are thin
 *   lines under the card; otherwise they wait in "Te esperan". Each appears exactly once.
 */
export type DmNowCombatant = { name: string; hidden: boolean }
export type DmNowEncounter = {
  id: string
  name: string
  status: 'initiative' | 'active'
  round: number
  /** Who acts now; null when no one is marked active. */
  turn: DmNowCombatant | null
  /** Who acts after, in order. */
  after: readonly DmNowCombatant[]
}
export type DmNowSession = { openedAt: string; lastNote: string | null }
export type DmNowThread = { nextScene: string; pendingReward: string; hasRecap: boolean }
export type DmNowRest = { id: string; kind: 'short' | 'long'; requester: string | null }
export type DmNowJoin = { id: string; name: string; at: string }

export type DmNowInput = {
  encounter: DmNowEncounter | null | 'loading' | 'error'
  otherLive: number
  session: DmNowSession | null | 'loading' | 'error' | 'off'
  thread: DmNowThread | null | 'loading' | 'error'
  prepShowing: boolean
  rest: DmNowRest | null
  joins: readonly DmNowJoin[]
}

/**
 * What "Empezar sesión" does in a calm card: `offer` it, `retry` the session read first (the
 * button is disabled with a retry line), or `hidden` with the journal link instead.
 */
export type DmNowStart = 'offer' | 'retry' | 'hidden'

/** R4: a hidden creature is never named; `hidden` says "Turno oculto". */
export type DmNowTurn = { now: { name: string } | 'hidden' | null; after: string[] }

export type DmNowMain =
  | { kind: 'loading' }
  | { kind: 'error' }
  | {
      kind: 'fight'
      encounterId: string
      name: string
      /** Null while initiative is rolled. */
      round: number | null
      /** Null while initiative is rolled or the combat state is not read yet. */
      turn: DmNowTurn | null
    }
  | { kind: 'session'; openedAt: string; lastNote: string | null; fightError: boolean }
  | {
      kind: 'thread'
      nextScene: string
      pendingReward: string
      hasRecap: boolean
      start: DmNowStart
    }
  | { kind: 'first'; start: DmNowStart; threadError: boolean }

export type DmNowLine =
  | { kind: 'session'; openedAt: string; action: 'add-note' }
  | { kind: 'other-fight'; count: number; action: 'open-combat' }
  | { kind: 'rest'; rest: DmNowRest; action: 'settle' }
  | { kind: 'join'; join: DmNowJoin; action: 'settle' }
  /** "y N más": links to "Te esperan", where the overflow waits. */
  | { kind: 'more'; count: number; action: 'to-waiting' }

export type DmNowFilled = 'continue' | 'add-note' | 'start' | 'prep'

export type DmNowView = {
  main: DmNowMain
  /** Where the one filled action of the view goes; null when the state has none. */
  filled: DmNowFilled | null
  lines: DmNowLine[]
  /** The rest and join requests "Te esperan" renders, because they are not lines here. */
  waiting: { rest: DmNowRest | null; joins: DmNowJoin[] }
}

/** Thin lines shown before "y N más". */
export const dmNowLineCap = 3

const byAge = (a: DmNowJoin, b: DmNowJoin) =>
  a.at === b.at ? a.id.localeCompare(b.id) : a.at.localeCompare(b.at)

function turnOf(encounter: DmNowEncounter): DmNowTurn | null {
  if (encounter.status !== 'active' || !encounter.turn) return null
  return {
    now: encounter.turn.hidden ? 'hidden' : { name: encounter.turn.name },
    after: encounter.after.filter((c) => !c.hidden).map((c) => c.name),
  }
}

function startOf(session: DmNowInput['session']): DmNowStart {
  if (session === 'off') return 'hidden'
  if (session === 'error') return 'retry'
  return 'offer'
}

const hasThread = (thread: DmNowThread) =>
  thread.nextScene.trim() !== '' || thread.pendingReward.trim() !== '' || thread.hasRecap

/** The thin lines of a live card, capped, and what overflows into "Te esperan". */
function liveLines(input: DmNowInput, sessionLine: DmNowSession | null) {
  const joins = [...input.joins].sort(byAge)
  const items: Exclude<DmNowLine, { kind: 'more' }>[] = []
  if (sessionLine)
    items.push({ kind: 'session', openedAt: sessionLine.openedAt, action: 'add-note' })
  if (input.otherLive > 0)
    items.push({ kind: 'other-fight', count: input.otherLive, action: 'open-combat' })
  if (input.rest) items.push({ kind: 'rest', rest: input.rest, action: 'settle' })
  for (const join of joins) items.push({ kind: 'join', join, action: 'settle' })
  if (items.length <= dmNowLineCap)
    return { lines: items as DmNowLine[], waiting: { rest: null, joins: [] } }
  const shown = items.slice(0, dmNowLineCap)
  const over = items.slice(dmNowLineCap)
  const lines: DmNowLine[] = [...shown, { kind: 'more', count: over.length, action: 'to-waiting' }]
  return {
    lines,
    waiting: {
      rest: over.find((line) => line.kind === 'rest')?.rest ?? null,
      joins: over.flatMap((line) => (line.kind === 'join' ? [line.join] : [])),
    },
  }
}

const calm = (input: DmNowInput) => ({
  lines: [] as DmNowLine[],
  waiting: { rest: input.rest, joins: [...input.joins].sort(byAge) },
})

export function dmNow(input: DmNowInput): DmNowView {
  const { encounter, session, thread } = input
  const openSession = typeof session === 'object' && session !== null ? session : null

  if (encounter === 'loading') return { main: { kind: 'loading' }, filled: null, ...calm(input) }

  if (typeof encounter === 'object' && encounter !== null) {
    return {
      main: {
        kind: 'fight',
        encounterId: encounter.id,
        name: encounter.name,
        round: encounter.status === 'active' ? encounter.round : null,
        turn: turnOf(encounter),
      },
      filled: 'continue',
      ...liveLines(input, openSession),
    }
  }

  if (openSession) {
    return {
      main: {
        kind: 'session',
        openedAt: openSession.openedAt,
        lastNote: openSession.lastNote,
        fightError: encounter === 'error',
      },
      filled: 'add-note',
      ...liveLines(input, null),
    }
  }

  if (encounter === 'error') return { main: { kind: 'error' }, filled: null, ...calm(input) }
  if (session === 'loading' || thread === 'loading')
    return { main: { kind: 'loading' }, filled: null, ...calm(input) }

  const start = startOf(session)
  if (thread !== 'error' && thread !== null && hasThread(thread)) {
    return {
      main: {
        kind: 'thread',
        nextScene: thread.nextScene,
        pendingReward: thread.pendingReward,
        hasRecap: thread.hasRecap,
        start,
      },
      filled: start === 'offer' ? 'start' : null,
      ...calm(input),
    }
  }

  // A first session: the prep card's next line is the filled action while it shows.
  const filled: DmNowFilled | null = input.prepShowing ? 'prep' : start === 'offer' ? 'start' : null
  return {
    main: { kind: 'first', start, threadError: thread === 'error' },
    filled,
    ...calm(input),
  }
}
