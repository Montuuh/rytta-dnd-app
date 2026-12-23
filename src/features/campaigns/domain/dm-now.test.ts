import { describe, expect, it } from 'vitest'
import {
  dmNow,
  type DmNowAway,
  type DmNowEncounter,
  type DmNowInput,
  type DmNowJoin,
  type DmNowNext,
  type DmNowView,
} from './dm-now'

const fight: DmNowEncounter = {
  id: 'e1',
  name: 'Emboscada en el muelle',
  status: 'active',
  round: 3,
  turn: { name: 'Sael', hidden: false },
  after: [
    { name: 'Bandido 1', hidden: false },
    { name: 'Tomás', hidden: false },
  ],
}
const session = { openedAt: '2026-12-21T20:00:00Z', lastNote: 'Tomás rompe el sello' }
const thread = { nextScene: 'Bajan a la cripta del faro', pendingReward: '120 po', hasRecap: true }
const emptyThread = { nextScene: '', pendingReward: '', hasRecap: false }
const rest = { id: 'r1', kind: 'short' as const, requester: 'Bruna' }
const oriol: DmNowJoin = { id: 'j1', name: 'Oriol', at: '2026-12-21T20:10:00Z' }
const lucia: DmNowJoin = { id: 'j2', name: 'Lucía', at: '2026-12-21T20:12:00Z' }

const base: DmNowInput = {
  encounter: null,
  otherLive: 0,
  session: null,
  thread,
  prepShowing: false,
  rest: null,
  joins: [],
  next: 'off',
}
const sael: DmNowAway = { characterId: 'c1', name: 'Sael', state: 'offer' }
const ahead: DmNowNext = { phase: 'ahead', away: [sael] }
const today: DmNowNext = { phase: 'today', away: [sael] }
const now = (over: Partial<DmNowInput>) => dmNow({ ...base, ...over })
const kinds = (view: DmNowView) => view.lines.map((line) => line.kind)

describe('RYT-255 Ahora: one row of the state table each', () => {
  it('1. an encounter read in flight holds a skeleton with nothing filled', () => {
    const view = now({ encounter: 'loading', session, rest, joins: [oriol] })
    expect(view.main).toEqual({ kind: 'loading' })
    expect(view.filled).toBeNull()
    expect(view.lines).toEqual([])
  })

  it('2. an active fight leads with Continuar and whose turn it is', () => {
    const view = now({ encounter: fight })
    expect(view.main).toEqual({
      kind: 'fight',
      encounterId: 'e1',
      name: 'Emboscada en el muelle',
      round: 3,
      turn: { now: { name: 'Sael' }, after: ['Bandido 1', 'Tomás'] },
    })
    expect(view.filled).toBe('continue')
    expect(view.lines).toEqual([])
  })

  it('3. while initiative is rolled there is no round and no turn line', () => {
    const view = now({ encounter: { ...fight, status: 'initiative', turn: null, after: [] } })
    expect(view.main).toMatchObject({ kind: 'fight', round: null, turn: null })
    expect(view.filled).toBe('continue')
  })

  it('4. a fight with an open session puts the session in a thin line', () => {
    const view = now({ encounter: fight, session })
    expect(view.main.kind).toBe('fight')
    expect(view.filled).toBe('continue')
    expect(view.lines).toEqual([
      { kind: 'session', openedAt: session.openedAt, action: 'add-note' },
    ])
  })

  it('5. a fight, an open session, a rest and two joins: the rest is a line, joins wait', () => {
    const view = now({ encounter: fight, session, rest, joins: [lucia, oriol] })
    expect(view.filled).toBe('continue')
    expect(kinds(view)).toEqual(['session', 'rest'])
    expect(view.lines[1]).toEqual({ kind: 'rest', rest, action: 'settle' })
    expect(view.waiting).toEqual({ rest: null, joins: [oriol, lucia] })
  })

  it('5b. everything of the moment at once is three lines, never more', () => {
    const view = now({ encounter: fight, session, otherLive: 2, rest, joins: [oriol] })
    expect(kinds(view)).toEqual(['session', 'other-fight', 'rest'])
    expect(view.waiting.joins).toEqual([oriol])
  })

  it('6. another live encounter is a thin line that opens Combate', () => {
    const view = now({ encounter: fight, otherLive: 1 })
    expect(view.lines).toEqual([{ kind: 'other-fight', count: 1, action: 'open-combat' }])
  })

  it('7. an open session without a fight offers Añadir nota; a join waits in Te esperan', () => {
    const view = now({ session, joins: [oriol] })
    expect(view.main).toEqual({
      kind: 'session',
      openedAt: session.openedAt,
      lastNote: session.lastNote,
      fightError: false,
      away: [],
    })
    expect(view.filled).toBe('add-note')
    expect(view.lines).toEqual([])
    expect(view.waiting.joins).toEqual([oriol])
  })

  it('7b. an open session without a fight keeps a rest request as a line', () => {
    const view = now({ session, rest })
    expect(view.lines).toEqual([{ kind: 'rest', rest, action: 'settle' }])
    expect(view.waiting.rest).toBeNull()
  })

  it('8. nothing live picks up the thread with Empezar sesión', () => {
    const view = now({})
    expect(view.main).toEqual({
      kind: 'thread',
      nextScene: thread.nextScene,
      pendingReward: '120 po',
      hasRecap: true,
      start: 'offer',
    })
    expect(view.filled).toBe('start')
    expect(view.lines).toEqual([])
  })

  it('9. with nothing live a rest request waits in Te esperan', () => {
    const view = now({ rest })
    expect(view.main.kind).toBe('thread')
    expect(view.lines).toEqual([])
    expect(view.waiting.rest).toEqual(rest)
  })

  it('10. a first session while the prep card shows: the prep line is the filled one', () => {
    const view = now({ thread: emptyThread, prepShowing: true })
    expect(view.main).toEqual({ kind: 'first', start: 'offer', threadError: false })
    expect(view.filled).toBe('prep')
  })

  it('11. a first session with the prep card hidden or complete fills Empezar sesión', () => {
    expect(now({ thread: emptyThread }).filled).toBe('start')
    expect(now({ thread: null }).main).toEqual({
      kind: 'first',
      start: 'offer',
      threadError: false,
    })
  })

  it('12. a failed encounter read under an open session keeps the session with an error line', () => {
    const view = now({ encounter: 'error', session })
    expect(view.main).toMatchObject({ kind: 'session', fightError: true })
    expect(view.filled).toBe('add-note')
    expect(view.lines).toEqual([])
  })

  it('13. a failed encounter read with no session is an error with retry and nothing filled', () => {
    const view = now({ encounter: 'error', rest })
    expect(view.main).toEqual({ kind: 'error' })
    expect(view.filled).toBeNull()
    expect(view.waiting.rest).toEqual(rest)
  })

  it('14. a failed session read disables Empezar sesión behind a retry', () => {
    const view = now({ session: 'error' })
    expect(view.main).toMatchObject({ kind: 'thread', start: 'retry' })
    expect(view.filled).toBeNull()
  })

  it('15. without a live layer Empezar sesión is hidden and the journal links instead', () => {
    const view = now({ session: 'off' })
    expect(view.main).toMatchObject({ kind: 'thread', start: 'hidden' })
    expect(view.filled).toBeNull()
  })
})

describe('RYT-263 Ahora with the next session: one row of the state table each', () => {
  const noDate = (error = false) => ({ kind: 'no-date', error, action: 'set-date' })
  const states: DmNowInput['next'][] = [null, 'loading', 'error', 'off', ahead, today]

  it('1. a fight is the same whatever the date says', () => {
    const plain = now({ encounter: fight, session, rest })
    for (const next of states) expect(now({ encounter: fight, session, rest, next })).toEqual(plain)
  })

  it('2. an open session without a date is the card of always, without a line for it', () => {
    expect(now({ session, next: null })).toEqual(now({ session }))
  })

  it('3. an open session on its day offers to leave absent who is not coming', () => {
    const view = now({ session, next: today, rest })
    expect(view.main).toMatchObject({ kind: 'session', away: [sael] })
    expect(view.filled).toBe('add-note')
    expect(kinds(view)).toEqual(['rest'])
    // Also when the encounters could not be read.
    expect(now({ session, next: today, encounter: 'error' }).main).toMatchObject({
      kind: 'session',
      fightError: true,
      away: [sael],
    })
  })

  it('4. an open session on any other day, or without knowing the date, offers nothing', () => {
    for (const next of [ahead, 'loading', 'error'] as const)
      expect(now({ session, next })).toEqual(now({ session }))
  })

  it('5. the date in flight holds the skeleton', () => {
    expect(now({ next: 'loading' })).toMatchObject({
      main: { kind: 'loading' },
      filled: null,
      lines: [],
    })
  })

  it('6. a date ahead leads, with what is left to prepare and Preparar filled', () => {
    const view = now({ next: ahead, rest, joins: [oriol] })
    expect(view.main).toEqual({
      kind: 'date',
      today: false,
      thread,
      threadError: false,
      start: 'offer',
    })
    expect(view.filled).toBe('prepare')
    expect(view.lines).toEqual([])
    expect(view.waiting).toEqual({ rest, joins: [oriol] })
  })

  it('6b. a last session with nothing left to do leaves no pending block, summary or not', () => {
    for (const none of [null, emptyThread, { ...emptyThread, hasRecap: true }])
      expect(now({ next: ahead, thread: none }).main).toMatchObject({ kind: 'date', thread: null })
  })

  it('6c. a failed session read leaves Preparar filled and Empezar behind its retry', () => {
    const view = now({ next: ahead, session: 'error' })
    expect(view.main).toMatchObject({ kind: 'date', start: 'retry' })
    expect(view.filled).toBe('prepare')
  })

  it('7. while the prep card shows, its next step is the filled one', () => {
    const view = now({ next: ahead, prepShowing: true })
    expect(view.main).toMatchObject({ kind: 'date', today: false })
    expect(view.filled).toBe('prep')
  })

  it('8. on its day Empezar is filled, with the prep card or without it', () => {
    for (const prepShowing of [false, true]) {
      const view = now({ next: today, prepShowing })
      expect(view.main).toMatchObject({ kind: 'date', today: true, start: 'offer' })
      expect(view.filled).toBe('start')
      expect(view.lines).toEqual([])
    }
  })

  it('9. on its day a failed session read asks to retry before starting', () => {
    const view = now({ next: today, session: 'error' })
    expect(view.main).toMatchObject({ kind: 'date', today: true, start: 'retry' })
    expect(view.filled).toBeNull()
  })

  it('10. without a date the card is the one of always and a thin line sets it', () => {
    for (const over of [{}, { thread: emptyThread }, { thread: emptyThread, prepShowing: true }])
      expect(now({ ...over, next: null })).toEqual({ ...now(over), lines: [noDate()] })
  })

  it('11. a date that could not be read is said in that line, and nothing waits for it', () => {
    for (const over of [{}, { thread: emptyThread }])
      expect(now({ ...over, next: 'error' })).toEqual({ ...now(over), lines: [noDate(true)] })
  })

  it('12. a failed read of the last session does not take the date away', () => {
    const view = now({ next: ahead, thread: 'error' })
    expect(view.main).toMatchObject({ kind: 'date', thread: null, threadError: true })
    expect(view.filled).toBe('prepare')
  })

  it('13. without knowing whether there is a fight, the error comes before any date', () => {
    for (const next of states)
      expect(now({ encounter: 'error', next })).toEqual(now({ encounter: 'error' }))
  })

  it('14. without a live layer nothing speaks of dates', () => {
    expect(now({ next: 'off' }).lines).toEqual([])
    expect(now({ next: 'off' }).main.kind).toBe('thread')
  })
})

describe('RYT-255 Ahora: the rest of the input space', () => {
  it('R4: a hidden creature acting or next is never named', () => {
    const view = now({
      encounter: {
        ...fight,
        turn: { name: 'Asesino', hidden: true },
        after: [
          { name: 'Sombra', hidden: true },
          { name: 'Tomás', hidden: false },
        ],
      },
    })
    expect(view.main).toMatchObject({ turn: { now: 'hidden', after: ['Tomás'] } })
    expect(JSON.stringify(view)).not.toMatch(/Asesino|Sombra/)
  })

  it('an active fight whose combat state is not read yet has no turn line', () => {
    expect(now({ encounter: { ...fight, turn: null } }).main).toMatchObject({ turn: null })
  })

  it('waits for the session and the thread before choosing a calm card', () => {
    expect(now({ session: 'loading' }).main.kind).toBe('loading')
    expect(now({ thread: 'loading' }).main.kind).toBe('loading')
    expect(now({ session: 'loading' }).filled).toBeNull()
  })

  it('a failed thread read still offers a first session, with a retry line', () => {
    expect(now({ thread: 'error' })).toMatchObject({
      main: { kind: 'first', threadError: true },
      filled: 'start',
    })
  })

  it('a first session with no live layer and no prep card has nothing filled', () => {
    expect(now({ thread: emptyThread, session: 'off' }).filled).toBeNull()
  })
})

describe('RYT-255 Ahora: properties', () => {
  const encounters: DmNowInput['encounter'][] = ['loading', 'error', null, fight]
  const sessions: DmNowInput['session'][] = ['loading', 'error', 'off', null, session]
  const threads: DmNowInput['thread'][] = ['loading', 'error', null, emptyThread, thread]
  const nexts: DmNowInput['next'][] = ['loading', 'error', 'off', null, ahead, today]
  const all: DmNowInput[] = []
  for (const encounter of encounters)
    for (const s of sessions)
      for (const t of threads)
        for (const prepShowing of [false, true])
          for (const otherLive of [0, 2])
            for (const r of [null, rest])
              for (const joins of [[], [oriol], [lucia, oriol]])
                for (const next of nexts)
                  all.push({
                    encounter,
                    session: s,
                    thread: t,
                    prepShowing,
                    otherLive,
                    rest: r,
                    joins,
                    next,
                  })

  it('never puts a join request under Ahora', () => {
    for (const input of all) expect(kinds(dmNow(input))).not.toContain('join')
  })

  it('shows every rest and join request exactly once, as a line or in Te esperan', () => {
    for (const input of all) {
      const view = dmNow(input)
      const ids = [
        ...view.lines.flatMap((line) => (line.kind === 'rest' ? [line.rest.id] : [])),
        ...(view.waiting.rest ? [view.waiting.rest.id] : []),
        ...view.waiting.joins.map((join) => join.id),
      ].sort()
      const expected = [...(input.rest ? [input.rest.id] : []), ...input.joins.map((j) => j.id)]
      expect(ids).toEqual(expected.sort())
    }
  })

  it('has exactly one filled action, or none when the state has no main action', () => {
    for (const input of all) {
      const view = dmNow(input)
      if (view.main.kind === 'loading' || view.main.kind === 'error') expect(view.filled).toBeNull()
      const start = 'start' in view.main ? view.main.start : null
      if (start === 'retry' || start === 'hidden')
        expect([null, 'prep', 'prepare']).toContain(view.filled)
      if (view.main.kind === 'fight') expect(view.filled).toBe('continue')
      if (view.main.kind === 'session') expect(view.filled).toBe('add-note')
      if (view.filled === 'prep') expect(['first', 'date']).toContain(view.main.kind)
      if (view.filled === 'prepare') expect(view.main).toMatchObject({ kind: 'date', today: false })
    }
  })

  it('orders the lines the same way for equal input', () => {
    const input = { ...base, encounter: fight, session, rest, joins: [lucia, oriol] }
    const reversed = { ...input, joins: [oriol, lucia] }
    expect(dmNow(input)).toEqual(dmNow(reversed))
    expect(dmNow(input)).toEqual(dmNow({ ...input }))
  })
})
