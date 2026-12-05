import type { Json } from './database.generated'

// Reviewed SQL contract for the RYT-212 living market migration (20270109120000_market_events);
// regenerate from local Supabase when the stack is available. start/end are DM-only; the notes are
// readable by the DM and by a Player whose character can see the shop (the Player lines only).
export type MarketFunctions = {
  start_market_event: {
    Args: { target_campaign: string; target_event: string; payload: Json; request_id: string }
    Returns: Json
  }
  end_market_event: {
    Args: {
      target_campaign: string
      target_event: string
      expected_revision: number
      request_id: string
    }
    Returns: Json
  }
  get_shop_market_notes: {
    Args: { target_campaign: string; target_shop: string }
    Returns: Json
  }
}
