import type { Json } from './database.generated'

// Reviewed SQL contract for the RYT-208 economy Treasury migration (20270106120000_economy_treasury);
// regenerate from local Supabase when the stack is available. All four are DM-only (admin access
// reads and writes as a DM); Players never reach them.
export type EconomyFunctions = {
  get_economy_snapshot: { Args: { target_campaign: string; since?: string | null }; Returns: Json }
  save_economy_charter: {
    Args: {
      target_campaign: string
      expected_revision: number
      payload: Json
      request_id: string
    }
    Returns: Json
  }
  acknowledge_finding: {
    Args: {
      target_campaign: string
      target_acknowledgement: string
      payload: Json
      request_id: string
    }
    Returns: Json
  }
  revoke_acknowledgement: {
    Args: { target_campaign: string; target_acknowledgement: string; request_id: string }
    Returns: Json
  }
  // RYT-209 (20270107120000): 1..50 typed fixes in one atomic batch; Returns {applied, undo}.
  apply_economy_fix: {
    Args: { target_campaign: string; request_id: string; actions: Json }
    Returns: Json
  }
}
