import { useEffect, useLayoutEffect, useRef } from 'react'
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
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

/** One operation may say several parts, each in its own message; a fight, something at each blow. */
const pace = { gatherMs: 150, gapMs: 1_000 }

/**
 * RYT-300: listens to what changes in the campaign and has only that read again, so its readings stop asking
 * by themselves (`quietInterval`). When the stamps cannot be had they ask as often as before.
 *
 * Draw it before the pages of the campaign: their first interval is decided as they start.
 */
export function FollowChanges({ userId, campaignId }: { userId: string; campaignId: string }) {
  const cache = useQueryClient()
  const enabled = config.VITE_DATA_MODE === 'supabase'
  const { data, isError } = useQuery({ ...stampsQuery(userId, campaignId), enabled })
  const opened = useRef(0)
  const seen = useRef<Stamps | undefined>(undefined)

  useLayoutEffect(() => {
    if (!enabled) return
    opened.current = Date.now()
    followCampaign(campaignId, true)
    return () => followCampaign(campaignId, false)
  }, [campaignId, enabled])

  useEffect(() => {
    if (!enabled) return
    const { ask, stop } = rounds(
      () => cache.invalidateQueries({ queryKey: stampsQuery(userId, campaignId).queryKey }),
      pace,
    )
    const leave = subscribeChanges(campaignId, ask)
    return () => {
      stop()
      leave()
    }
  }, [cache, campaignId, enabled, userId])

  useEffect(() => {
    if (!enabled) return
    const readAgain = (parts: readonly ChangePart[]) => {
      if (parts.length === 0) return
      void cache.invalidateQueries({
        queryKey: ['private', userId, 'campaign', campaignId],
        predicate: ({ queryKey }) => reads(parts, queryKey.slice(4)),
      })
    }
    if (isError) {
      followCampaign(campaignId, false)
      // What they ask for now decides their next interval.
      return readAgain(changeParts)
    }
    if (!data) return
    followCampaign(campaignId, true)
    const parts = changedParts(seen.current, data, Date.now() - opened.current)
    seen.current = data
    readAgain(parts)
  }, [cache, campaignId, data, enabled, isError, userId])
  return null
}
