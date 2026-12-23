import type { Page } from '@playwright/test'

/**
 * RYT-263 SDK contract fixture: the next session of one campaign, as get_next_session and its three
 * writes answer it, and finish_game. One server may be installed on several pages (two DMs, a DM and a Player).
 * TEST DATA with invented names. Authorization, locks and the live-session triggers are verified in
 * tests/database/next-session.test.ts; this follows the shapes and refusals the screens read.
 *
 * identity.ts hands the five functions to `nextSessionRpc`: without a server on the page there is no
 * date, so other specs see the app as before.
 */

type Respond = (data: unknown, status?: number) => Promise<void>
const methods = [
  'get_next_session',
  'set_next_session',
  'remove_next_session',
  'answer_next_session',
  'finish_game',
] as const
type Method = (typeof methods)[number]
export const nextSessionMethods: ReadonlySet<string> = new Set(methods)

const hour = 60 * 60 * 1000
const dayMs = 24 * hour
const iso = (at: number) => new Date(at).toISOString()

/** What a wall clock of `zone` shows at a moment. */
export function wallClock(at: number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value
  return {
    day: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  }
}
/** The moment a day and an hour name in a zone. */
export function instantOf(day: string, time: string, zone: string) {
  const wanted = Date.parse(`${day}T${time}:00Z`)
  let at = wanted
  for (let turn = 0; turn < 2; turn++) {
    const shown = wallClock(at, zone)
    at += wanted - Date.parse(`${shown.day}T${shown.time}:00Z`)
  }
  return at
}
export const addDays = (day: string, count: number) =>
  iso(Date.parse(`${day}T12:00:00Z`) + count * dayMs).slice(0, 10)

export type NextSessionPerson = {
  user_id: string
  /** The username; the server answers it only for a person without a character. */
  name: string | null
  character?: { id: string; name: string; class_key: string | null; absent?: boolean } | null
  answer?: 'yes' | 'no' | null
  note?: string
  /** Joined after the last move: no "moved" for them. */
  late?: boolean
}
export type NextSessionDate = {
  day: string
  time?: string
  time_zone?: string
  place?: string
  note?: string
  moved_from?: string | null
  started?: boolean
}
export type NextSessionOptions = {
  /** Every other account is a Player when it is in `people`, and refused when it is not. */
  dmIds: readonly string[]
  people?: readonly NextSessionPerson[]
  /** Its own day may have gone by: then it is the DM's `last`. */
  date?: NextSessionDate | null
  /** The server's moment (ISO), running from here on; the real one when left out. */
  now?: string
}

type Stored = {
  id: string
  revision: number
  day_revision: number
  day_set_at: string
  updated_at: string
  day: string
  time: string
  time_zone: string
  place: string
  note: string
  moved_from: string | null
  started_at: number | null
  ended: boolean
}
type Reply = { data: unknown; status?: number }
const refusal = (message: string, status = 400): Reply => ({
  data: { code: message === 'Forbidden' ? '42501' : 'P0001', message, details: null, hint: null },
  status: message === 'Forbidden' ? 403 : status,
})

const servers = new WeakMap<Page, NextSessionServer>()

export function nextSessionServer(options: NextSessionOptions) {
  const people = (options.people ?? []).map((person) => ({
    ...person,
    character: person.character ?? null,
    answer: person.answer ?? null,
    note: person.note ?? '',
  }))
  /** Every call, in order. */
  const calls: { method: string; body: Record<string, unknown>; actor: string }[] = []
  const delays = new Map<string, number>()
  const failures = new Map<string, { message: string; times: number; applied: boolean }>()
  const requests = new Map<string, string>()
  let shift = options.now ? Date.parse(options.now) - Date.now() : 0
  let ids = 0
  const now = () => Date.now() + shift

  const stored = (date: NextSessionDate): Stored => ({
    id: `d0000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
    revision: 1,
    day_revision: 1,
    day_set_at: iso(now()),
    updated_at: iso(now()),
    day: date.day,
    time: date.time ?? '19:00',
    time_zone: date.time_zone ?? 'Europe/Madrid',
    place: date.place ?? '',
    note: date.note ?? '',
    moved_from: date.moved_from ?? null,
    started_at: date.started ? now() : null,
    ended: false,
  })
  let row: Stored | null = options.date ? stored(options.date) : null

  const startsAt = (date: Stored) => instantOf(date.day, date.time, date.time_zone)
  const endsAt = (date: Stored) =>
    date.started_at !== null
      ? date.started_at + dayMs
      : Math.max(
          instantOf(addDays(date.day, 1), '00:00', date.time_zone),
          startsAt(date) + 4 * hour,
        )
  const isLive = (date: Stored | null): date is Stored =>
    date !== null && !date.ended && now() < endsAt(date)
  const forgetAnswers = () => {
    for (const person of people) Object.assign(person, { answer: null, note: '' })
  }
  const movedTo = (date: Stored, patch: Partial<Stored>): Stored => ({
    ...date,
    ...patch,
    moved_from: date.day,
    revision: date.revision + 1,
    day_revision: date.day_revision + 1,
    day_set_at: iso(now()),
    updated_at: iso(now()),
  })

  const state = (actor: string) => {
    const dm = options.dmIds.includes(actor)
    const me = people.find((person) => person.user_id === actor)
    const live = isLive(row) ? row : null
    const open = live !== null && live.started_at === null
    return {
      now: iso(now()),
      dm,
      can_answer: open && !dm && me !== undefined,
      next: live && {
        id: live.id,
        revision: live.revision,
        day_revision: live.day_revision,
        day_set_at: live.day_set_at,
        starts_at: iso(startsAt(live)),
        updated_at: live.updated_at,
        time_zone: live.time_zone,
        day: live.day,
        time: live.time,
        over_at: iso(!dm && live.started_at !== null ? startsAt(live) + dayMs : endsAt(live)),
        place: live.place,
        note: live.note,
        moved_from: me?.late ? null : live.moved_from,
        answers_open: open,
        ...(dm ? { started: live.started_at !== null } : {}),
      },
      people: live
        ? people.map(({ user_id, name, character, answer, note }) => ({
            me: user_id === actor,
            user_id: dm || user_id === actor ? user_id : null,
            // A person with a character is called by it: the username stays on the server.
            name: character ? null : name,
            character: character && {
              id: character.id,
              name: character.name,
              class_key: character.class_key,
              ...(dm ? { absent: character.absent ?? false } : {}),
            },
            answer,
            note,
          }))
        : [],
      last:
        dm && row && !live
          ? { day: row.day, time: row.time, time_zone: row.time_zone, place: row.place }
          : null,
    }
  }

  const answer = (body: Record<string, unknown>, actor: string): Reply | null => {
    const me = people.find((person) => person.user_id === actor)
    if (options.dmIds.includes(actor) || !me) return refusal('Forbidden')
    if (
      !isLive(row) ||
      row.id !== body.target_session ||
      row.day_revision !== Number(body.seen_day)
    )
      return refusal('Stale revision')
    if (row.started_at !== null) return refusal('Answers closed')
    Object.assign(me, { answer: body.going ? 'yes' : 'no', note: String(body.answer_note) })
    return null
  }

  const remove = (body: Record<string, unknown>, actor: string): Reply | null => {
    if (!options.dmIds.includes(actor)) return refusal('Forbidden')
    if (!isLive(row)) return null
    if (row.id !== body.seen_session || row.revision !== Number(body.seen_revision))
      return refusal('Stale revision')
    row = null
    forgetAnswers()
    return null
  }

  const set = (body: Record<string, unknown>, actor: string): Reply | null => {
    if (!options.dmIds.includes(actor)) return refusal('Forbidden')
    const written = {
      day: String(body.session_day),
      time: String(body.session_time).slice(0, 5),
      time_zone: String(body.session_zone),
      place: String(body.session_place),
      note: String(body.session_note),
    }
    const today = wallClock(now(), written.time_zone).day
    if (written.day < today || written.day > addDays(today, 366)) return refusal('Invalid date')
    const live = isLive(row) ? row : null
    const seen = body.seen_session ?? null
    if (live ? live.id !== seen || live.revision !== Number(body.seen_revision) : false)
      return refusal('Stale revision')
    if (!live && seen !== null && seen !== row?.id) return refusal('Stale revision')
    const another = live !== null && live.day !== written.day
    if (!live || (another && (live.started_at !== null || startsAt(live) <= now()))) {
      row = stored(written)
      forgetAnswers()
    } else if (another) {
      row = movedTo(live, written)
      forgetAnswers()
    } else if (
      (Object.keys(written) as (keyof typeof written)[]).some((key) => live[key] !== written[key])
    )
      row = { ...live, ...written, revision: live.revision + 1, updated_at: iso(now()) }
    return null
  }

  /** The game is over: its date ends and who was left absent is back. */
  const finish = () => {
    if (row && startsAt(row) <= now()) row = { ...row, ended: true }
    for (const person of people)
      if (person.character) person.character = { ...person.character, absent: false }
  }

  const write = (method: string, body: Record<string, unknown>, actor: string): Reply => {
    const id = String(body.request_id)
    const payload = JSON.stringify([method, actor, body])
    const prior = requests.get(id)
    if (prior !== undefined && prior !== payload) return refusal('Request mismatch')
    if (prior === undefined) {
      const run = { answer_next_session: answer, remove_next_session: remove }[method] ?? set
      const refused = run(body, actor)
      if (refused) return refused
      requests.set(id, payload)
    }
    return { data: state(actor) }
  }

  const server = {
    calls,
    people,
    state,
    /** The calls of one function. */
    sent: (method: Method) => calls.filter((call) => call.method === method),
    install(page: Page) {
      servers.set(page, server)
      return server
    },
    /** Milliseconds each call of a function waits before it answers. */
    delay: (method: Method, ms: number) => void delays.set(method, ms),
    delayFor: (method: string) => delays.get(method) ?? 0,
    /** The next calls are refused; with `applied`, they were done and only the answer was lost. */
    fail: (method: Method, message = 'Server unavailable', times = 1, applied = false) =>
      void failures.set(method, { message, times, applied }),
    recover: (method: Method) => void failures.delete(method),
    /** The server's moment from here on (ISO). */
    setNow: (at: string) => {
      shift = Date.parse(at) - Date.now()
    },
    /** Another DM set a date, or took it away. */
    put: (date: NextSessionDate | null) => {
      row = date && stored(date)
      forgetAnswers()
    },
    /** Another DM moved it to another day. */
    move: (day: string) => {
      if (!row) return
      row = movedTo(row, { day })
      forgetAnswers()
    },
    /** Another DM corrected it, the same day. */
    edit: (patch: Partial<Pick<Stored, 'time' | 'place' | 'note'>>) => {
      if (row) row = { ...row, ...patch, revision: row.revision + 1, updated_at: iso(now()) }
    },
    /** A live session was opened, or closed. */
    start: () => {
      if (isLive(row)) row = { ...row, started_at: row.started_at ?? now() }
    },
    end: finish,
    answer: (userId: string, said: 'yes' | 'no' | null, note = '') => {
      const person = people.find((entry) => entry.user_id === userId)
      if (person) Object.assign(person, { answer: said, note })
    },
    setAbsent: (characterId: string, absent: boolean) => {
      const person = people.find((entry) => entry.character?.id === characterId)
      if (person?.character) person.character = { ...person.character, absent }
    },
    handle(method: string, body: Record<string, unknown>, actor: string): Reply {
      calls.push({ method, body, actor })
      const failure = failures.get(method)
      if (failure && failure.times > 0) {
        failure.times -= 1
        if (failure.applied) write(method, body, actor)
        return refusal(failure.message, 500)
      }
      if (method === 'finish_game') {
        if (!options.dmIds.includes(actor)) return refusal('Forbidden')
        finish()
        return { data: null }
      }
      if (method !== 'get_next_session') return write(method, body, actor)
      return options.dmIds.includes(actor) || people.some((person) => person.user_id === actor)
        ? { data: state(actor) }
        : refusal('Forbidden')
    },
  }
  return server
}
export type NextSessionServer = ReturnType<typeof nextSessionServer>

/** The hook identity.ts calls for the five functions. */
export async function nextSessionRpc(
  page: Page,
  method: string,
  body: Record<string, unknown>,
  { actor, dm }: { actor: string; dm: boolean },
  respond: Respond,
) {
  const server = servers.get(page)
  if (!server && method === 'finish_game') return respond(null, dm ? 200 : 403)
  if (!server)
    return method === 'get_next_session'
      ? respond({ now: iso(Date.now()), dm, can_answer: false, next: null, people: [], last: null })
      : respond(refusal('Forbidden').data, 403)
  const wait = server.delayFor(method)
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  const reply = server.handle(method, body, actor)
  return respond(reply.data, reply.status)
}
