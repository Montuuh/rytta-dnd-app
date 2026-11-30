import type { Json } from './database.generated'

// Reviewed SQL contract for the RYT-190 AI ledger (20261231120000_ai_ledger.sql); regenerate from
// local Supabase when the stack is available. Reserve and settle belong to the server function.
export type AiFunctions = {
  ai_my_status: { Args: { p_campaign: string }; Returns: Json }
  admin_ai_overview: { Args: Record<string, never>; Returns: Json }
  // RYT-195 (20270101120000_ai_jobs_forge.sql): a campaign's jobs for its DMs, or own Library jobs.
  ai_my_jobs: { Args: { p_campaign: string | null }; Returns: Json }
}
