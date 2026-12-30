import { config } from '@/shared/lib/config'
import type { SendFailure } from '@/shared/lib/failures'

/** RYT-276: one report to the server. No answer, or a server in trouble, is asked again later. */
export const sendFailure: SendFailure = async (report) => {
  const { getSupabase } = await import('./supabase')
  const db = getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
  const { data, error, status } = await db
    .rpc('report_failure', { report })
    .abortSignal(AbortSignal.timeout(15_000))
  if (!error) {
    const { accepted } = data as { accepted: boolean | null }
    // Null: it is of an account that is no longer the one that asks.
    return accepted === null ? 'later' : accepted ? 'accepted' : 'refused'
  }
  return status >= 400 && status < 500 && ![401, 408, 429].includes(status) ? 'refused' : 'later'
}
