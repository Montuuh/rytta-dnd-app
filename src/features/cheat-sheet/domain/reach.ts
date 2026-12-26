export type ReachFacts = {
  /** Whoever has the device: signed in, or known by the mark while the session cannot be read. */
  reader: string | null
  /** The session has ended, not only failed to be read. */
  signedOut: boolean
  /** The backend does not answer. */
  cut: boolean
  /** The reader has opened the sheet on this device. */
  marked: boolean
  /** A screen the whole table looks at. */
  table: boolean
  playerView: boolean
  /** The campaign in the address; null outside one. */
  campaignId: string | null
  /** The reader's role there, read or kept on the device; null when neither is known. */
  role: 'dm' | 'player' | null
  /** Inside through the admin panel, not as a member; null until that is known. */
  adminInside: boolean | null
}

/**
 * Whether the cheat sheet is within reach. `button`: its button is in the header. `open`: no button,
 * but a sheet that is already open goes on, so a connection that comes back takes nothing from the
 * reader's eyes. `none`: whoever is looking must not have it.
 */
export type Reach = 'button' | 'open' | 'none'

export function sheetReach(facts: ReachFacts): Reach {
  if (facts.signedOut || facts.table) return 'none'
  // The session is being read again: nobody else has come.
  if (!facts.reader) return 'open'
  if (facts.campaignId === null) return facts.cut && facts.marked ? 'button' : 'open'
  if (facts.role === null) return 'open'
  if (facts.role === 'player' || facts.playerView || facts.adminInside) return 'none'
  return facts.adminInside === null ? 'open' : 'button'
}
