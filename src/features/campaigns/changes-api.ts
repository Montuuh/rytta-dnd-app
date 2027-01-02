import { useEffect, useLayoutEffect, useState } from 'react'
import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { config } from '@/shared/lib/config'
import { followCampaign, liveChannelUp, livePollInterval } from '@/shared/lib/live-poll'
import { rounds } from '@/shared/lib/rounds'
import { changesChannelKey, loadStamps, subscribeChanges } from './data/changes-repository'
import { changedParts, changeParts, reads, type ChangePart, type Stamps } from './domain/changes'

// Outside the campaign's own scope: an operation reads that one again, and has nothing to ask here.
const stampsQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign-stamps', campaignId],
    queryFn: ({ signal }) => loadStamps(campaignId, signal),
    refetchInterval: () => livePollInterval(liveChannelUp(changesChannelKey(campaignId)), 10_000),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    staleTime: 0,
    retry: 1,
  })

/**
 * One operation may say several parts, each in its own message; a fight, something at each blow. A reading that
 * takes longer than the limit does not hold back what came after it.
 */
const pace = { gatherMs: 150, gapMs: 1_000, limitMs: 4_000 }

/** Compares each answer with the last one and has what changed read again. */
function follower(cache: QueryClient, userId: string, campaignId: string) {
  const openedAt = Date.now()
  let seen: Stamps | undefined
  const scope = ['private', userId, 'campaign', campaignId]
  const readAgain = (parts: readonly ChangePart[]) => {
    // A satchel joins the reading of the campaign's things that is on its way: one that left before this change
    // would count as read after it.
    const things = { queryKey: [...scope, 'catalogue'], exact: true }
    if (parts.includes('items') && cache.getQueryData(things.queryKey))
      void cache.cancelQueries(things)
    return cache.invalidateQueries({
      queryKey: scope,
      predicate: ({ queryKey }) => {
        const key = queryKey.slice(4)
        // The counters of the party show what is being sent before it is answered, and a reading made meanwhile
        // would write over it. That queue reads the whole campaign when it ends (`useResourceAction`).
        if (key[0] === 'characters' && cache.isMutating({ mutationKey: ['resources', campaignId] }))
          return false
        return reads(parts, key)
      },
    })
  }
  return {
    /** Ends when what changed has been read. */
    async take(stamps: Stamps) {
      followCampaign(campaignId, Date.now())
      if (stamps === seen) return
      const parts = changedParts(seen, stamps, Date.now() - openedAt)
      seen = stamps
      if (parts.length > 0) await readAgain(parts)
    },
    async lost() {
      followCampaign(campaignId, null)
      // What they ask for now decides their next interval.
      await readAgain(changeParts)
    },
  }
}

/**
 * RYT-300: listens to what changes in the campaign and has only that read again, so its readings stop asking
 * by themselves (`quietInterval`). When the stamps cannot be had they ask as often as before.
 *
 * Draw it before the pages of the campaign: their first interval is decided as they start.
 */
export function FollowChanges({ userId, campaignId }: { userId: string; campaignId: string }) {
  const cache = useQueryClient()
  const enabled = config.VITE_DATA_MODE === 'supabase'
  const stamps = stampsQuery(userId, campaignId)
  const { data, isError, dataUpdatedAt } = useQuery({ ...stamps, enabled })
  const [follow] = useState(() => follower(cache, userId, campaignId))

  useLayoutEffect(() => {
    if (!enabled) return
    followCampaign(campaignId, Date.now())
    return () => followCampaign(campaignId, null)
  }, [campaignId, enabled])

  useEffect(() => {
    if (!enabled) return
    const { queryKey } = stampsQuery(userId, campaignId)
    const { ask, stop } = rounds(async () => {
      await cache.invalidateQueries({ queryKey })
      // The next question waits for these readings too: it would cut them.
      const answer = cache.getQueryState(queryKey)
      if (answer?.status === 'success' && answer.data) await follow.take(answer.data)
    }, pace)
    const leave = subscribeChanges(campaignId, ask)
    return () => {
      stop()
      leave()
    }
  }, [cache, campaignId, enabled, follow, userId])

  // `dataUpdatedAt`: an answer that says the same is news too, it says that nothing changed.
  useEffect(() => {
    if (!enabled) return
    if (isError) void follow.lost()
    else if (data) void follow.take(data)
  }, [data, dataUpdatedAt, enabled, follow, isError])
  return null
}
