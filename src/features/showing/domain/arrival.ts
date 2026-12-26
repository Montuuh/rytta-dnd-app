/**
 * RYT-266 (M2): what happens on a Player's screen when something is shown to them. Covering what
 * somebody was doing is the worse mistake, so whatever may be in use gives a line at the top.
 */
export type ArrivalFacts = {
  /** A field has the focus, or any dialog, sheet, menu or picture is open (`inUse`). */
  busy: boolean
  /** It is their turn in a fight. */
  ownTurn: boolean
  /** Dice are rolling or a finger is on the screen. After 6 s it no longer counts as passing. */
  passing: boolean
  /** It belongs to another campaign than the one on screen. */
  elsewhere: boolean
  /** Another show covers the screen now; its own dialog also makes `busy` true. */
  showing: boolean
  /** The line of a former show is still at the top. */
  lined: boolean
}
export type Arrival = 'open' | 'swap' | 'line' | 'wait'

export function arrival(facts: ArrivalFacts): Arrival {
  if (facts.elsewhere) return 'line'
  if (facts.showing) return 'swap'
  if (facts.lined || facts.busy || facts.ownTurn) return 'line'
  return facts.passing ? 'wait' : 'open'
}
/** The longest a passing thing holds an arrival. */
export const passingMs = 6000
