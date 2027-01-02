import { z } from 'zod'
import { config } from '@/shared/lib/config'
import { trackLiveChannel } from '@/shared/lib/live-poll'
import { stampsSchema } from '../domain/changes'

async function client() {
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

/** RYT-300: a stamp for each part of the campaign, another one after any change. */
export async function loadStamps(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_campaign_stamps', { target_campaign: z.uuid().parse(campaignId) })
    .abortSignal(signal)
  if (error) throw new Error('unavailable')
  return stampsSchema.parse(data)
}

export const changesChannelKey = (campaignId: string) => `changes:${campaignId}`

/** Follows the campaign's secret-free signal; the stamps are asked for more often without the channel. */
export function subscribeChanges(campaignId: string, onChange: () => void) {
  let stop: (() => void) | undefined
  let cancelled = false
  const status = trackLiveChannel(changesChannelKey(campaignId))
  void (async () => {
    try {
      const db = await client()
      const { activeSchema } = await import('@/shared/api/supabase')
      const campaign = z.uuid().parse(campaignId)
      const channel = db
        .channel(changesChannelKey(campaign))
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: activeSchema(),
            table: 'campaign_changes',
            filter: `campaign_id=eq.${campaign}`,
          },
          () => onChange(),
        )
        .subscribe((next) => {
          if (cancelled) return
          status.set(next === 'SUBSCRIBED')
          // A (re)connection may have missed a change.
          if (next === 'SUBSCRIBED') onChange()
        })
      stop = () => void db.removeChannel(channel)
      if (cancelled) stop()
    } catch {
      // The stamps are polled without realtime.
    }
  })()
  return () => {
    cancelled = true
    status.release()
    stop?.()
  }
}
