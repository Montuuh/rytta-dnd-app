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
 * - `next`: the next session's date (RYT-263). `ahead` leads the card between games and `today` starts
 *   the game; null without a date. `away` are the characters of who said they are not coming, offered
 *   to be left absent while that day's session is open.
 * - `rest`, `joins`: a rest request and the join requests. A rest belongs to the moment: during a
 *   fight or an open session it is a thin line under the card, otherwise it waits in "Te esperan".
 *   Join requests (like orders and proposals) always wait in "Te esperan". Each appears once.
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

export type DmNowAway = { characterId: string; name: string; state: 'offer' | 'away' }
export type DmNowNext = { phase: 'ahead' | 'today'; away: readonly DmNowAway[] }

export type DmNowInput = {
  encounter: DmNowEncounter | null | 'loading' | 'error'
  otherLive: number
  session: DmNowSession | null | 'loading' | 'error' | 'off'
  thread: DmNowThread | null | 'loading' | 'error'
  prepShowing: boolean
  rest: DmNowRest | null
  joins: readonly DmNowJoin[]
  next: DmNowNext | null | 'loading' | 'error' | 'off'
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
  | {
      kind: 'session'
      openedAt: string
      lastNote: string | null
      fightError: boolean
      away: readonly DmNowAway[]
    }
  | {
      kind: 'date'
      today: boolean
      /** What the last session left to do; null when it left nothing. */
      thread: DmNowThread | null
      threadError: boolean
      start: DmNowStart
    }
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
  | { kind: 'no-date'; error: boolean; action: 'set-date' }

export type DmNowFilled = 'continue' | 'add-note' | 'start' | 'prep' | 'prepare'

export type DmNowView = {
  main: DmNowMain
  /** Where the one filled action of the view goes; null when the state has none. */
  filled: DmNowFilled | null
  lines: DmNowLine[]
  /** The rest and join requests "Te esperan" renders, because they are not lines here. */
  waiting: { rest: DmNowRest | null; joins: DmNowJoin[] }
}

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

const hasPending = (thread: DmNowThread) =>
  thread.nextScene.trim() !== '' || thread.pendingReward.trim() !== ''
const hasThread = (thread: DmNowThread) => hasPending(thread) || thread.hasRecap

/** The thin lines of a live card: only what belongs to the moment (at most three). */
function liveLines(input: DmNowInput, sessionLine: DmNowSession | null) {
  const lines: DmNowLine[] = []
  if (sessionLine)
    lines.push({ kind: 'session', openedAt: sessionLine.openedAt, action: 'add-note' })
  if (input.otherLive > 0)
    lines.push({ kind: 'other-fight', count: input.otherLive, action: 'open-combat' })
  if (input.rest) lines.push({ kind: 'rest', rest: input.rest, action: 'settle' })
  return { lines, waiting: { rest: null, joins: [...input.joins].sort(byAge) } }
}

const calm = (input: DmNowInput) => ({
  lines: [] as DmNowLine[],
  waiting: { rest: input.rest, joins: [...input.joins].sort(byAge) },
})

/** Between games without a date, or without knowing it: the thin line where it is set. */
const undated = (input: DmNowInput): ReturnType<typeof calm> => ({
  ...calm(input),
  lines:
    input.next === null || input.next === 'error'
      ? [{ kind: 'no-date', error: input.next === 'error', action: 'set-date' }]
      : [],
})

export function dmNow(input: DmNowInput): DmNowView {
  const { encounter, session, thread } = input
  const next = typeof input.next === 'object' ? input.next : null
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
        away: next?.phase === 'today' ? next.away : [],
      },
      filled: 'add-note',
      ...liveLines(input, null),
    }
  }

  if (encounter === 'error') return { main: { kind: 'error' }, filled: null, ...calm(input) }
  if (session === 'loading' || thread === 'loading' || input.next === 'loading')
    return { main: { kind: 'loading' }, filled: null, ...calm(input) }

  const start = startOf(session)
  if (next) {
    const today = next.phase === 'today'
    const left = typeof thread === 'object' && thread !== null && hasPending(thread) ? thread : null
    const ready: DmNowFilled | null = start === 'offer' ? 'start' : null
    return {
      main: { kind: 'date', today, thread: left, threadError: thread === 'error', start },
      filled: today ? ready : input.prepShowing ? 'prep' : 'prepare',
      ...calm(input),
    }
  }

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
      ...undated(input),
    }
  }

  // A first session: the prep card's next line is the filled action while it shows.
  const filled: DmNowFilled | null = input.prepShowing ? 'prep' : start === 'offer' ? 'start' : null
  return {
    main: { kind: 'first', start, threadError: thread === 'error' },
    filled,
    ...undated(input),
  }
}
