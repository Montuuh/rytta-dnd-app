import { config } from '@/shared/lib/config'
import { ShowError } from '../domain/shows'

/** The signed-in client. Demo mode shows nothing. */
export async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new ShowError('unavailable')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}
