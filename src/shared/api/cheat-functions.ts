import type { Json } from './database.generated.ts'

// Reviewed SQL contract for RYT-268 (20270304120000_cheat_sheet): "Lo tuyo", the DM's own leaf of the cheat
// sheet. It belongs to an active member whose role in that campaign is dm, and to nobody else: a second DM has
// their own. Admin access reads null and may not write. Returns are JSON, validated by the cheat sheet's adapter
// against the types below.
//
// Errors: 'Forbidden' (not a DM of the campaign, one that does not exist, an OAuth token, a write with admin
// access), 'Invalid request', 'Stale revision' (the paper has other words since it was read), 'Too many pins' (40).

export type CheatPinKind = 'rule' | 'creature' | 'item'

export type CheatPin = {
  kind: CheatPinKind
  /**
   * rule: a glossary id, spells and house rules included ('condition.prone', 'homebrew.<uuid>'). creature: a
   * bestiary key ('srd:wolf', 'hb:<uuid>'). item: the uuid of its definition.
   */
  ref: string
  /** As it was called when it was pinned: what is left when the thing is gone. */
  name: string
}

/** get_cheat_sheet. Pins in the order they were pinned; before the first write, an empty sheet at revision 0. */
export type CheatSheetRow = { note: string; note_revision: number; pins: CheatPin[] }

export type CheatFunctions = {
  /** → CheatSheetRow | null; null with admin access */
  get_cheat_sheet: { Args: { target_campaign: string }; Returns: Json | null }
  /**
   * 4000 characters at most. The words that are already there are no conflict, whatever the revision: a save
   * whose answer was lost can be sent again. → { note_revision }
   */
  save_cheat_note: {
    Args: { target_campaign: string; note: string; seen_revision: number }
    Returns: Json
  }
  /**
   * Pinning twice changes nothing, the name included; so does unpinning what is not there. `name`, up to 120
   * characters on one line, only counts when pinning. → { pins }
   */
  set_cheat_pin: {
    Args: {
      target_campaign: string
      kind: CheatPinKind
      ref: string
      name: string
      pinned: boolean
    }
    Returns: Json
  }
}
