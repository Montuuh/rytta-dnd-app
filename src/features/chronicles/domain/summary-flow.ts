import type { WayOut } from '@/shared/ui/use-ways-out'
import type { BookErrorCode } from './book'

/** RYT-258 (H7): what the summary's editor shows and where the keyboard goes, in one place. */

/**
 * What waits for a yes because it loses something typed: `cancel` this page, `leave` it any other
 * way, `skip` closing the session without the episode, `theirs` keeping the other person's text,
 * `restart` dropping what came back from this device and was written on since.
 */
export type SummaryAsk =
  { about: 'cancel' | 'skip' | 'theirs' | 'restart' } | { about: 'leave'; way: WayOut }
/** `stored`: this device keeps the text, a closed tab included. */
export type Written = { unsaved: boolean; stored: boolean }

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
  | { type: 'ask'; ask: SummaryAsk; written: Written }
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
      return mustAsk(flow, event.ask, event.written) ? { ...flow, asking: event.ask } : flow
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
 * The one rule for every way out (a link, a jump, Back, the Player view, a closed tab): kept on
 * this device, the person goes and is told so once; not kept, they are asked first.
 */
export const losesOnLeaving = ({ unsaved, stored }: Written) => unsaved && !stored

/**
 * Whether it takes a yes. While a save is on its way only leaving can lose the text: refused, it
 * goes back to a page that is gone. Beside both texts, keeping theirs always loses one's own.
 */
export function mustAsk(flow: SummaryFlow, ask: SummaryAsk, written: Written) {
  if (flow.done) return false
  if (ask.about === 'leave') return losesOnLeaving(written)
  if (flow.busy || flow.phase === 'reading') return false
  return ask.about === 'theirs' ? flow.phase === 'choosing' : written.unsaved
}

/**
 * The one line that says why the text is not saved, or not safe: no connection says more than the
 * failure it causes, and a text too long cannot be sent again as it is.
 */
export const summaryLine = (
  flow: SummaryFlow,
  { over = false, unkept = false }: { over?: boolean; unkept?: boolean } = {},
): 'offline' | 'over' | 'unkept' | SummaryFlow['problem'] =>
  flow.done
    ? null
    : !flow.online
      ? 'offline'
      : over && flow.phase === 'writing'
        ? 'over'
        : (flow.problem ?? (unkept ? 'unkept' : null))
