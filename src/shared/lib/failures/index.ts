import { buildId } from '../app-version'
import { currentIdentity, onIdentityChange } from '../identity-scope'
import { newRequestId } from '../request-id'
import { describeError, isFault, traceOf } from './describe'
import { browserOf, deviceOf } from './device'
import { campaignOf, placeOf } from './place'
import { dropFailure, keepFailure, pendingFailures } from './queue'
import type { FailureKind, FailureReport, SendFailure } from './report'
import type { ServerFailure } from './server'

export { serverFailure } from './server'
export type { Delivery, FailureKind, SendFailure } from './report'

/**
 * RYT-276 (ADR 084): what fails on this device reaches whoever runs Rytta. Nothing here throws, asks
 * for anything on screen or waits for the network: a failure of this file is never one more failure.
 */
export type FailureState = 'sending' | 'sent' | 'waiting' | 'refused'

/** The same failure once in this long, and so many different ones, for each time the app is opened. */
const quiet = 10 * 60_000
const most = 15
const again = 60_000

let send: SendFailure | null = null
let routeOfPage = () => '/'
let busy = false
let timer: ReturnType<typeof setTimeout> | undefined
let noted = 0
const seen = new Map<string, number>()
const states = new Map<string, FailureState>()
/** Those a screen shows, whole: one already sent may still get its words. */
const shown = new Map<string, FailureReport>()
/** Those from before the session was known: words added to one would be nobody's. */
const nameless = new Set<string>()
const listeners = new Set<() => void>()

const say = (id: string, state: FailureState) => {
  if (states.get(id) === state) return
  states.set(id, state)
  for (const listener of listeners) listener()
}
export const failureState = (id: string | null) => (id ? (states.get(id) ?? null) : null)
export const takesWords = (id: string | null) => id !== null && !nameless.has(id)
export const onFailureState = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const cut = (value: string | null | undefined, longest: number) => value?.slice(0, longest) || null

type Failure = {
  kind: FailureKind
  operation?: string | null
  code?: string | null
  cause?: string | null
  error?: string | null
  trace?: string | null
  note?: string | null
}

function reportOf(failure: Failure): FailureReport {
  const route = routeOfPage()
  const standalone =
    (navigator as { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true
  return {
    id: newRequestId(),
    by: currentIdentity() ?? null,
    at: Date.now(),
    kind: failure.kind,
    place: placeOf(route),
    campaign: campaignOf(route),
    operation: cut(failure.operation, 80),
    code: cut(failure.code, 10),
    cause: cut(failure.cause, 160),
    error: cut(failure.error, 300),
    trace: cut(failure.trace, 2500),
    note: cut(failure.note, 1000),
    build: buildId,
    device: deviceOf(navigator.userAgent, navigator.maxTouchPoints),
    browser: browserOf(navigator.userAgent),
    installed: standalone,
  }
}

/** Keeps a report and sends it. Null when nobody is listening, or when it was said a moment ago. */
function note(failure: Failure, always = false): string | null {
  if (!send) return null
  try {
    const report = reportOf(failure)
    const key = [report.kind, report.place, report.operation, report.code, report.cause].join('|')
    const last = seen.get(key)
    if (!always && (noted >= most || (last !== undefined && report.at - last < quiet))) return null
    seen.set(key, report.at)
    noted += 1
    keepFailure(report)
    if (always) shown.set(report.id, report)
    if (currentIdentity() === undefined) nameless.add(report.id)
    say(report.id, 'sending')
    void deliver()
    return report.id
  } catch {
    return null
  }
}

/** Sends what waits, one by one, and stops at the first that gets no answer. */
async function deliver(): Promise<void> {
  if (!send || busy) return
  busy = true
  clearTimeout(timer)
  try {
    const done = new Set<string>()
    for (;;) {
      const viewer = currentIdentity()
      // One of an account waits for that account to be the one signed in.
      const next = pendingFailures().find(
        ({ id, by }) => !done.has(id) && (by === null || by === viewer),
      )
      if (!next) return
      const answer = await send(next).catch(() => 'later' as const)
      if (answer === 'later') {
        for (const { id } of pendingFailures()) if (states.has(id)) say(id, 'waiting')
        timer = setTimeout(() => void deliver(), again)
        return
      }
      done.add(next.id)
      // Words that arrived meanwhile are still to be sent.
      const now = pendingFailures().find(({ id }) => id === next.id)
      if (answer === 'accepted' && now && now.note !== next.note) done.delete(next.id)
      else dropFailure(next.id)
      say(next.id, answer === 'accepted' ? 'sent' : 'refused')
    }
  } finally {
    busy = false
  }
}

/** A screen broke. Always kept: its page says what became of the report. */
export const noteCrash = (error: unknown, components?: string | null) =>
  note(
    {
      kind: 'crash',
      ...describeError(error),
      trace: [traceOf((error as { stack?: unknown } | null)?.stack), traceOf(components, 10)]
        .filter(Boolean)
        .join('\n--\n'),
    },
    true,
  )

/** An error that nobody expected: data that is not understood, or code that breaks out of a screen. */
export function noteError(error: unknown, operation?: string | null) {
  if (!isFault(error)) return
  const data = Array.isArray((error as { issues?: unknown }).issues)
  note({
    kind: data ? 'data' : 'script',
    operation,
    ...describeError(error),
    trace: data ? null : traceOf((error as Error).stack),
  })
}

export const noteServerFailure = ({ operation, code, error }: ServerFailure) =>
  void note({ kind: 'server', operation, code, error })

/** A part of the app whose file is not there, though this is still the version that is published. */
export const noteMissingFile = (file: string) =>
  void note({ kind: 'file', cause: file, error: `Missing file: ${file}` })

/** What somebody tells in their own words. */
export const tellProblem = (words: string) => note({ kind: 'told', note: words.trim() }, true)

/** What they were doing when a screen broke. It goes with the report, sent already or not. */
export function addWords(id: string, words: string) {
  const report = pendingFailures().find((waiting) => waiting.id === id) ?? shown.get(id)
  if (!report || !words.trim()) return
  keepFailure({ ...report, note: cut(words.trim(), 1000) })
  say(id, 'sending')
  void deliver()
}

/** Which reading of the app this was, from the words of its key: never an id. */
export const operationOfKey = (key: readonly unknown[] | undefined): string | null => {
  const words = (key ?? []).filter(
    (part): part is string => typeof part === 'string' && /^[a-z][a-z-]{1,30}$/.test(part),
  )
  return words.length > 0 ? `read/${words.slice(0, 3).join('/')}` : null
}

/** From now on what fails is told. `route` is the app's own address, without the deploy base. */
export function followFailures(options: { send: SendFailure; route: () => string }) {
  send = options.send
  routeOfPage = options.route
  const failed = (event: ErrorEvent) => {
    // A resource, another site's script or an extension: nothing of ours is in it.
    if (!event.error || !event.filename?.startsWith(window.location.origin)) return
    noteError(event.error)
  }
  const rejected = ({ reason }: PromiseRejectionEvent) => {
    const stack = (reason as { stack?: unknown } | null)?.stack
    if (typeof stack === 'string' && stack.includes(window.location.origin)) noteError(reason)
  }
  const back = () => void deliver()
  window.addEventListener('error', failed)
  window.addEventListener('unhandledrejection', rejected)
  window.addEventListener('online', back)
  const stop = onIdentityChange(back)
  void deliver()
  return () => {
    send = null
    clearTimeout(timer)
    window.removeEventListener('error', failed)
    window.removeEventListener('unhandledrejection', rejected)
    window.removeEventListener('online', back)
    stop()
  }
}
