import { isFinalKitError, type KitErrorReason } from './kit-review'

/**
 * RYT-247 (S7 A): what the one line under the character's name shows about the starting kit. It
 * is the only place that decides it: the sheet renders whatever this returns.
 *
 * - `origin`: who sent the claim the line is about. `creation` (the quick sheet or the wizard that
 *   just opened the sheet), `list` (the reader, from "Te falta" or its claim sheet), `retry` (the
 *   reader, from the trouble line's "Pedirlo otra vez") or `none` (no claim in this visit).
 * - `phase`: where that claim is. `idle` only goes with `none`.
 * - `failure`: why it failed, for `failed`; for `none` a failure left from another visit (a claim
 *   kept on this device that the server still expects).
 * - `ready`: the sheet's reads are newer than the claim, so the count and the gold are true.
 * - `canRetry`: asking again can help (the claim is kept on this device and the server still
 *   allows one).
 */
export type KitLineOrigin = 'creation' | 'list' | 'retry' | 'none'
export type KitLinePhase = 'idle' | 'inFlight' | 'succeeded' | 'failed'
export type KitLineInput = {
  origin: KitLineOrigin
  phase: KitLinePhase
  failure: KitErrorReason | null
  missingCount: number
  ready: boolean
  encumbered: boolean
  gold: number | null
  canRetry: boolean
}

/** What the line shows. `reserved` holds its height with nothing in it; `unchanged` leaves the
 * line as it was before the reader pressed (their control shows the wait); `focus` asks the
 * sheet to move focus onto the line (or its button) when the control the reader used is gone. */
export type KitLine =
  | { kind: 'nothing' }
  | { kind: 'reserved' }
  | { kind: 'unchanged' }
  | {
      kind: 'trouble'
      reason: KitErrorReason
      /** `offer`: "Pedirlo otra vez"; `busy`: the same button while it asks; null: none. */
      retry: 'offer' | 'busy' | null
      focus: 'line' | 'button' | null
    }
  | { kind: 'ready'; gold: number | null; encumbered: boolean; focus: boolean }
  | { kind: 'missing'; count: number; focus: boolean }

const trouble = (
  reason: KitErrorReason,
  canRetry: boolean,
  focus: 'line' | 'button' | null,
): KitLine => {
  const retry = canRetry && !isFinalKitError(reason) ? 'offer' : null
  return { kind: 'trouble', reason, retry, focus: retry ? focus : focus && 'line' }
}

/** While a claim is on its way, or its answer waits for fresh reads. */
function waiting(origin: KitLineOrigin, failure: KitErrorReason | null): KitLine {
  if (origin === 'creation') return { kind: 'reserved' }
  if (origin === 'retry')
    return { kind: 'trouble', reason: failure ?? 'unavailable', retry: 'busy', focus: null }
  return { kind: 'unchanged' }
}

export function kitLineState(input: KitLineInput): KitLine {
  const { origin, phase, failure } = input
  if (phase === 'inFlight') return waiting(origin, failure)
  if (phase === 'failed')
    // The reader's own claim keeps focus on the button they can press again; after creating, the
    // line itself is where the reader lands.
    return trouble(
      failure ?? 'unavailable',
      input.canRetry,
      origin === 'list' || origin === 'retry' ? 'button' : 'line',
    )
  if (phase === 'succeeded') {
    if (!input.ready) return waiting(origin, failure)
    if (input.missingCount === 0)
      return { kind: 'ready', gold: input.gold, encumbered: input.encumbered, focus: true }
    return origin === 'none'
      ? { kind: 'nothing' }
      : { kind: 'missing', count: input.missingCount, focus: true }
  }
  // A later visit: only a failure left unresolved is said.
  return failure ? trouble(failure, input.canRetry, null) : { kind: 'nothing' }
}
