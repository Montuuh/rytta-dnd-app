import type { QueryClient } from '@tanstack/react-query'
import { combatStateQuery, encountersQuery } from '@/features/combat'

/**
 * Whether a fight is being played, from what the open screens have already read: opening the sheet
 * asks for nothing and waits for nothing.
 */
export function fightOn(cache: QueryClient, userId: string, campaignId: string): boolean {
  const states = cache.getQueriesData<{ encounter?: { status: string } | null }>({
    queryKey: combatStateQuery(userId, campaignId, null).queryKey.slice(0, -2),
  })
  if (states.some(([, state]) => state?.encounter?.status === 'active')) return true
  const encounters = cache.getQueryData(encountersQuery(userId, campaignId).queryKey)
  return encounters?.some(({ status }) => status === 'active') ?? false
}
