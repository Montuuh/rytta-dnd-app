import type { Json } from './database.generated'

// Reviewed SQL contract for the RYT-233 MCP foundation (20270128120000_mcp_foundation): the
// consent page, the member's AI connections and the DM's switches. The server-only functions
// (mcp_begin, mcp_finish) are not called from the app.
export type McpFunctions = {
  mcp_authorization: { Args: { target_authorization: string }; Returns: Json }
  mcp_save_connection: {
    Args: { target_authorization: string; campaign_ids: string[]; chosen_toolsets: string[] }
    Returns: string
  }
  mcp_my_connections: { Args: Record<string, never>; Returns: Json }
  mcp_update_connection: {
    Args: { target_connection: string; campaign_ids: string[]; chosen_toolsets: string[] }
    Returns: Json
  }
  mcp_revoke_connection: { Args: { target_connection: string }; Returns: string }
  mcp_campaign_settings: { Args: { target_campaign: string }; Returns: Json }
  mcp_set_campaign_access: {
    Args: { target_campaign: string; dms: boolean; players: boolean; expected_revision: number }
    Returns: number
  }
  mcp_cut_campaign_connection: {
    Args: { target_campaign: string; target_connection: string }
    Returns: boolean
  }
  // RYT-234 (20270129120000_mcp_pending_actions, preview from 20270130120000): the member's own
  // pending changes and their decision, first party only.
  mcp_my_pending: { Args: { target_campaign: string | null }; Returns: Json }
  mcp_decide: { Args: { target_pending: string; approve: boolean }; Returns: Json }
  // RYT-237 (20270201120000_mcp_account_ui).
  mcp_campaign_choices: { Args: Record<string, never>; Returns: Json }
  mcp_usage: { Args: { days: number }; Returns: Json }
}
