import type { BookErrorCode } from './book'

/** RYT-258 (H7): what the summary's editor shows and where the keyboard goes, in one place. */

/**
 * What waits for a yes because it leaves something typed behind: `cancel` this page, `route` a
 * link, `skip` closing the session without the episode, `theirs` keeping the other person's text.
 */
export type SummaryAsk =
  { about: 'cancel' } | { about: 'route'; route: string } | { about: 'skip' } | { about: 'theirs' }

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
  /** The question on screen, over everything else. */
  asking: SummaryAsk | null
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
  /** Someone wants to leave something typed behind; `unsaved` when there is something. */
  | { type: 'ask'; ask: SummaryAsk; unsaved: boolean }
  /** The question was answered, either way. */
  | { type: 'answered' }

/** An untitled episode starts in its title; a titled one goes on in its text. */
const opening = (titled: boolean): SummaryFocus => (titled ? 'text' : 'title')

export function startSummary(input: {
  held: boolean
  clash: boolean
  titled: boolean
  online: boolean
}): SummaryFlow {
  const at = { busy: false, done: false, problem: null, asking: null, online: input.online }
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
    case 'ask':
      return mustAsk(flow, event.ask, event.unsaved) ? { ...flow, asking: event.ask } : flow
    case 'answered':
      return { ...flow, asking: null }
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

/**
 * Whether it takes a yes. While a save is on its way nothing is discarded: refused, the text waits
 * on the device. Beside both texts, keeping theirs always loses the writer's own.
 */
export function mustAsk(flow: SummaryFlow, ask: SummaryAsk, unsaved: boolean) {
  if (flow.busy || flow.done || flow.phase === 'reading') return false
  return ask.about === 'theirs' ? flow.phase === 'choosing' : unsaved
}

/** Whether a yes loses the text for good. A link leaves it here, if this device keeps it. */
export const askLoses = (ask: SummaryAsk, safe: boolean) => ask.about !== 'route' || !safe

/**
 * The one line that says why the text is not saved: no connection says more than the failure it
 * causes, and a text too long cannot be sent again as it is.
 */
export const summaryLine = (
  flow: SummaryFlow,
  over = false,
): 'offline' | 'over' | SummaryFlow['problem'] =>
  flow.done
    ? null
    : !flow.online
      ? 'offline'
      : over && flow.phase === 'writing'
        ? 'over'
        : flow.problem
