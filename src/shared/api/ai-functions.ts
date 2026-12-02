import type { Json } from './database.generated'

// Reviewed SQL contract for the RYT-190 AI ledger (20261231120000_ai_ledger.sql); regenerate from
// local Supabase when the stack is available. Reserve and settle belong to the server function.
export type AiFunctions = {
  ai_my_status: { Args: { p_campaign: string }; Returns: Json }
  admin_ai_overview: { Args: Record<string, never>; Returns: Json }
  // RYT-195 (20270101120000_ai_jobs_forge.sql): a campaign's jobs for its DMs, or own Library jobs.
  ai_my_jobs: { Args: { p_campaign: string | null }; Returns: Json }
  // RYT-190 and RYT-196 (20270105120000_ai_admin_panel.sql): the IA tab of Administration.
  admin_ai_set_access: {
    Args: { p_campaign: string; p_assistants: string[]; p_monthly_cap_usd: number | null }
    Returns: Json
  }
  admin_ai_set_budget: {
    Args: {
      p_enabled: boolean
      p_monthly_cap_usd: number
      p_campaign_cap_usd: number
      p_player_oracle_cap_usd: number
      p_requests_per_minute: number
    }
    Returns: Json
  }
  admin_ai_set_credit: { Args: { p_credit_usd: number | null }; Returns: Json }
  admin_ai_month: { Args: { p_month: string | null }; Returns: Json }
  admin_ai_log: { Args: { p_month: string | null }; Returns: Json }
}
