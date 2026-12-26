import type { Json } from './database.generated'

// Reviewed SQL contract for the RYT-211 gold journal migration (20270108120000_gold_journal);
// regenerate from local Supabase when the stack is available. All are DM-only (admin access reads
// and writes as a DM); Players never reach them. Results are JSON validated by the economy adapter.
export type GoldFunctions = {
  award_gold: {
    Args: { target_campaign: string; payload: Json; request_id: string }
    Returns: Json
  }
  charge_gold: {
    Args: { target_campaign: string; payload: Json; request_id: string }
    Returns: Json
  }
  undo_gold: {
    Args: { target_campaign: string; target_group: string; request_id: string }
    Returns: Json
  }
  list_gold_movements: {
    Args: {
      target_campaign: string
      target_character?: string | null
      before_at?: string | null
      max_rows?: number
      // RYT-247 (20270214120000): without it a 'starting' row reads 'manual'.
      with_starting?: boolean
      // RYT-265 (20270302120000): without it a 'stash' row reads 'manual'.
      with_stash?: boolean
    }
    Returns: Json
  }
  save_reward_promise: {
    Args: {
      target_campaign: string
      target_promise: string
      expected_revision: number
      payload: Json
      request_id: string
    }
    Returns: Json
  }
  set_reward_promise_status: {
    Args: {
      target_campaign: string
      target_promise: string
      expected_revision: number
      new_status: 'open' | 'paid' | 'void'
      request_id: string
    }
    Returns: Json
  }
  list_reward_promises: {
    Args: { target_campaign: string; target_quest?: string | null }
    Returns: Json
  }
}
