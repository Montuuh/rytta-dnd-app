import type { BookErrorCode } from './book'

/** RYT-258 (H7): what the summary's editor shows and where the keyboard goes, in one place. */

export type SummaryFocus = 'title' | 'text' | 'pen' | 'choice' | 'heading'
export type SummaryFlow = {
  /**
   * `reading` someone else writes and there is only their text; `writing` the box; `choosing` both
   * texts.
   */
  phase: 'reading' | 'writing' | 'choosing'
  /** A save is on its way: what is on screen is what was sent, so it cannot change. */
  busy: boolean
  /** The episode's page is next; until it comes the screen stays as it is, keyboard and all. */
  done: boolean
  online: boolean
  problem: Exclude<BookErrorCode, 'pen' | 'stale'> | null
  /** `n` tells two moves to the same place apart; a `soft` one never takes focus from a control. */
  focus: { on: SummaryFocus; n: number; soft?: true } | null
}

export type SummaryEvent =
  | { type: 'connection'; online: boolean }
  /** The pen asked for on opening is someone else's; `typed` when there is already text to lose. */
  | { type: 'penHeld'; typed: boolean }
  /** The pen is the writer's: the box opens, or both texts when a copy waited here. */
  | { type: 'turn'; titled: boolean; clash: boolean }
  /** Nobody else holds the pen now: its notice goes, with the button that may have had focus. */
  | { type: 'freed' }
  | { type: 'save' }
  | { type: 'refused'; code: BookErrorCode }
  | { type: 'saved' }
  /** The save stopped before this text, for a reason said elsewhere (the session's journal). */
  | { type: 'stopped' }
  /** From both texts back to the box, to go on writing. */
  | { type: 'rewrite' }
  | { type: 'keepTheirs' }

/** An untitled episode starts in its title; a titled one goes on in its text. */
const opening = (titled: boolean): SummaryFocus => (titled ? 'text' : 'title')

export function startSummary(input: {
  held: boolean
  clash: boolean
  titled: boolean
  online: boolean
}): SummaryFlow {
  const at = { busy: false, done: false, problem: null, online: input.online }
  if (input.held) return { ...at, phase: 'reading', focus: { on: 'pen', n: 1 } }
  if (input.clash) return { ...at, phase: 'choosing', focus: { on: 'choice', n: 1 } }
  return { ...at, phase: 'writing', focus: { on: opening(input.titled), n: 1 } }
}

export function summaryFlow(flow: SummaryFlow, event: SummaryEvent): SummaryFlow {
  if (flow.done) return flow
  const go = (on: SummaryFocus) => ({ on, n: (flow.focus?.n ?? 0) + 1 })
  switch (event.type) {
    case 'connection':
      return {
        ...flow,
        online: event.online,
        problem: event.online && flow.problem === 'unavailable' ? null : flow.problem,
      }
    case 'penHeld':
      // With something typed the box stays: the save tells, and both texts show then.
      return flow.phase === 'writing' && !flow.busy && !event.typed
        ? { ...flow, phase: 'reading', focus: go('pen') }
        : flow
    case 'turn':
      if (flow.phase !== 'reading') return flow
      return event.clash
        ? { ...flow, phase: 'choosing', focus: go('choice') }
        : { ...flow, phase: 'writing', focus: go(opening(event.titled)) }
    case 'freed':
      return flow.phase === 'choosing' ? { ...flow, focus: { ...go('choice'), soft: true } } : flow
    case 'save':
      return canSend(flow) ? { ...flow, busy: true, problem: null } : flow
    case 'refused':
      return event.code === 'pen' || event.code === 'stale'
        ? { ...flow, phase: 'choosing', busy: false, problem: null, focus: go('choice') }
        : // The keyboard stays where it was: on Guardar, to try again.
          { ...flow, busy: false, problem: event.code }
    case 'stopped':
      return { ...flow, busy: false }
    case 'rewrite':
      return flow.phase === 'choosing' && !flow.busy
        ? { ...flow, phase: 'writing', focus: go('text') }
        : flow
    case 'saved':
      return { ...flow, busy: true, done: true, problem: null, focus: go('heading') }
    case 'keepTheirs':
      return flow.phase === 'choosing' && !flow.busy
        ? { ...flow, busy: true, done: true, focus: go('heading') }
        : flow
  }
}

export const canSend = (flow: SummaryFlow) =>
  flow.online && !flow.busy && (flow.phase === 'writing' || flow.phase === 'choosing')

/** The one line over the text, if any: no connection says more than the failure it causes. */
export const summaryLine = (flow: SummaryFlow): 'offline' | SummaryFlow['problem'] =>
  !flow.online && !flow.done ? 'offline' : flow.problem
