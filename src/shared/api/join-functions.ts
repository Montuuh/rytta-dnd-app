import type { Json } from './database.generated'

// Reviewed SQL contract for RYT-245 (20270212120000_table_join): joining a table by code. Wrong,
// renewed or expired codes answer status 'unknown'. Errors: 'Invalid code' (malformed, not
// counted), 'Too many attempts', 'Member limit', 'Too many requests', 'Request unavailable',
// 'Forbidden', 'Invalid request'.
type JoinCodeRow = { code: string; expires_at: string; generation: number }

export type JoinFunctions = {
  ensure_campaign_join_code: { Args: { target_campaign: string }; Returns: JoinCodeRow[] }
  renew_campaign_join_code: {
    Args: { target_campaign: string; expected_generation: number }
    Returns: JoinCodeRow[]
  }
  /** status: unknown | open | member | pending | refused | full | invited */
  preview_campaign_join: { Args: { join_code: string }; Returns: Json }
  /** status: unknown | member | pending | refused | full, with campaign_id and request_id.
   * 'full': no seat, or the table's waiting requests at their cap (no longer an error). */
  request_campaign_join: { Args: { join_code: string }; Returns: Json }
  withdraw_campaign_join: { Args: { join_request_id: string }; Returns: undefined }
  my_join_requests: {
    Args: Record<string, never>
    Returns: {
      id: string
      campaign_id: string
      campaign_name: string
      status: string
      created_at: string
      expires_at: string
      /** 20270224120000: Rytta username of the table's DM while the request waits; else null. */
      dm_name: string | null
    }[]
  }
  list_campaign_join_requests: {
    Args: { target_campaign: string; include_recent: boolean }
    Returns: {
      id: string
      user_id: string
      display_name: string
      email: string
      status: string
      created_at: string
      decided_at: string | null
    }[]
  }
  /** { status: accepted | refused, campaign_id, user_id } */
  decide_campaign_join: { Args: { join_request_id: string; accept: boolean }; Returns: Json }
  /** { status: accepted | full, campaign_id, accepted: user ids, remaining } */
  decide_all_campaign_joins: { Args: { target_campaign: string }; Returns: Json }
}

/** Realtime row of public.join_request_signals: ids, status and revision only, no names. */
export type JoinRequestSignalRow = {
  request_id: string
  campaign_id: string
  user_id: string
  status: 'pending' | 'accepted' | 'refused' | 'withdrawn' | 'lapsed'
  revision: number
  updated_at: string
}
