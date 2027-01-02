import { useSyncExternalStore } from 'react'
import { campaignCheckedAt, watchFollowed } from './live-poll'

/**
 * Since when what a screen shows is known to be right: when it was read or, in a campaign that says what changes,
 * when it last said that nothing else had. One that could not be read again is as old as its reading.
 */
export function useCheckedAt(campaignId: string, readAt: number, failed: boolean) {
  const checkedAt = useSyncExternalStore(watchFollowed, () => campaignCheckedAt(campaignId))
  return failed || readAt === 0 ? readAt : Math.max(readAt, checkedAt)
}
