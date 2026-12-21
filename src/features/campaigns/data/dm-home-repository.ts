import { z } from 'zod'
import { config } from '@/shared/lib/config'
import { dmHomeSchema, type DmHome } from '../domain/dm-home'

/**
 * The demo campaign has no orders, proposals or invitations and no start record. Its prep facts
 * say hidden, so the demo never shows a preparation card it could not keep.
 */
const demoHome: DmHome = {
  orders: [],
  orders_pending: 0,
  proposals_pending: 0,
  invitations_pending: 0,
  unlinked_players: 0,
  prep: {
    recorded: false,
    hidden: true,
    players: 0,
    storeroom_live: 0,
    encounters: 0,
    session_started: false,
  },
}

/** RYT-255: what the DM's landing reads in one round trip (get_dm_home). */
export async function getDmHome(campaignId: string, signal?: AbortSignal): Promise<DmHome> {
  if (config.VITE_DATA_MODE !== 'supabase') return demoHome
  const { getSupabase } = await import('@/shared/api/supabase')
  const client = getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
  let query = client.rpc('get_dm_home', { target_campaign: z.uuid().parse(campaignId) })
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw new Error(error.message.includes('Forbidden') ? 'forbidden' : 'unavailable')
  return dmHomeSchema.parse(data)
}
