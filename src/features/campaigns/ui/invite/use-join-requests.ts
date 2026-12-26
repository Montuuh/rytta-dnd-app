import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { config } from '@/shared/lib/config'
import { joinRequestsQuery, useJoinSignals } from '../../join-api'

/**
 * RYT-245 (I6 B): who is asking to join one table, for its DMs. The signal channel refetches at
 * once and the list polls every 5 s while it is down; the server decides who may read it.
 */
export function useOpenJoinRequests(campaignId: string, enabled: boolean) {
  const { state } = useAuth()
  const live = config.VITE_DATA_MODE === 'supabase'
  useJoinSignals(enabled && live ? { kind: 'dm', campaignId } : null)
  return useQuery({
    ...joinRequestsQuery(state.user!.id, campaignId),
    enabled: enabled && live,
    select: (rows) => rows.filter((row) => row.status === 'pending'),
  })
}
