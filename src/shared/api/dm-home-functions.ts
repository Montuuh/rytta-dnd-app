import type { Json } from './database.generated'

// Reviewed SQL contract for RYT-255 (20270219120000_dm_command_centre). Errors: 'Forbidden'
// (not a DM of the campaign), 'Invalid request', 'Request mismatch' (a request id reused for
// another call or by another account), 'Quota exceeded' (1000 sessions).
export type DmHomeOrder = {
  id: string
  created_at: string
  kind: 'purchase' | 'sale'
  shop_id: string
  shop_name: string
  character_id: string
  character_name: string
  total: number
  line_count: number
  /** The name of the first line's item (by name), null for an order without lines. */
  first_item: string | null
  /** That item's {en|es: {name, description}} or null. */
  first_item_translations: Json | null
  /** A line carries a Player's price different from the listed one: it opens the ledger. */
  offered: boolean
}

export type DmHome = {
  /** The five oldest pending orders. */
  orders: DmHomeOrder[]
  /** Every count is capped at 1000 (prep.players included in practice by the member quota). */
  orders_pending: number
  proposals_pending: number
  invitations_pending: number
  unlinked_players: number
  prep: {
    /** A start record made at creation (RYT-246) exists. */
    recorded: boolean
    hidden: boolean
    /** Active Player members. */
    players: number
    /** Capped at 1000. */
    storeroom_live: number
    /** Every encounter whatever its status, capped at 1000. */
    encounters: number
    session_started: boolean
  }
}

export type DmHomeFunctions = {
  get_dm_home: { Args: { target_campaign: string }; Returns: Json }
  /** get_chronicle_live's object as the DM reads it plus `opened`: whether this request opened
   * the session (false when one was already open, and on a replay of a request that did not). */
  open_chronicle_session: { Args: { target_campaign: string; request_id: string }; Returns: Json }
}
