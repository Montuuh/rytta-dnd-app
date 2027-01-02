import { useEffect } from 'react'
import { queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { config } from '@/shared/lib/config'
import { liveChannelUp, livePollInterval, slowPollMs } from '@/shared/lib/live-poll'
import { loadPart } from '@/shared/lib/failed-parts'
import type { JoinRepository } from './data/join-repository'
import { normalizeJoinCode } from './domain/join-code'
import {
  joinChannelKey,
  JoinError,
  type JoinCode,
  type JoinDecideAll,
  type JoinDecision,
  type JoinRequestResult,
  type JoinScope,
  type MyJoinRequest,
} from './domain/join-status'

/**
 * RYT-245: joining a table by code. Live data mode only; the demo has no campaign routes. The
 * code RPCs run on the database: the browser never decides who may join.
 */
async function repository(): Promise<JoinRepository> {
  if (config.VITE_DATA_MODE !== 'supabase') throw new JoinError('unavailable')
  const [{ getSupabase }, { createJoinRepository }] = await loadPart(() =>
    Promise.all([import('@/shared/api/supabase'), import('./data/join-repository')]),
  )
  return createJoinRepository(
    getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!),
  )
}

/** Screens that need the answer now (waiting, invite, table view) while their hook is mounted. */
const watching = new Map<string, number>()
function watch(key: string) {
  watching.set(key, (watching.get(key) ?? 0) + 1)
  return () => {
    const count = (watching.get(key) ?? 0) - 1
    if (count > 0) watching.set(key, count)
    else watching.delete(key)
  }
}
/** 5 s while a screen needs it and the channel is down; 60 s otherwise. */
const joinPollMs = (key: string) =>
  (watching.get(key) ?? 0) > 0
    ? livePollInterval(liveChannelUp(key), 5_000, slowPollMs)
    : slowPollMs

const poll = (key: () => string) =>
  ({
    refetchInterval: () => joinPollMs(key()),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    staleTime: 0,
    retry: 1,
  }) as const

const campaignScope = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId] as const
const joinCodeKey = (userId: string, campaignId: string) =>
  [...campaignScope(userId, campaignId), 'join-code'] as const
const joinRequestsScope = (userId: string, campaignId: string) =>
  [...campaignScope(userId, campaignId), 'join-requests'] as const
const myJoinRequestsKey = (userId: string) => ['private', userId, 'join', 'requests'] as const
const joinPreviewScope = (userId: string) => ['private', userId, 'join', 'preview'] as const

/** The DM's live code of one table; created when missing or expired. */
export const joinCodeQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: joinCodeKey(userId, campaignId),
    queryFn: async ({ signal }) => (await repository()).ensureCode(campaignId, signal),
    refetchInterval: slowPollMs,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  })

/**
 * What a code opens. Every read is a recorded attempt on the server, so nothing refetches by
 * itself (no focus, reconnect or retry) and a mounted screen reuses its answer; an action marks it
 * stale and the next mount asks again.
 */
export const joinPreviewQuery = (userId: string, code: string) =>
  queryOptions({
    queryKey: [...joinPreviewScope(userId), normalizeJoinCode(code)],
    queryFn: async ({ signal }) => (await repository()).preview(code, signal),
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

/** The viewer's own requests: pending, plus decided in the last 24 hours. */
export const myJoinRequestsQuery = (userId: string) =>
  queryOptions({
    queryKey: myJoinRequestsKey(userId),
    queryFn: async ({ signal }) => (await repository()).mine(signal),
    ...poll(() => joinChannelKey({ kind: 'player', userId })),
  })

/** The requests to one table, for its DMs; `includeRecent` adds who got in during the last 12 h. */
export const joinRequestsQuery = (userId: string, campaignId: string, includeRecent = false) =>
  queryOptions({
    queryKey: [...joinRequestsScope(userId, campaignId), includeRecent ? 'recent' : 'open'],
    queryFn: async ({ signal }) => (await repository()).list(campaignId, includeRecent, signal),
    ...poll(() => joinChannelKey({ kind: 'dm', campaignId })),
  })

export type JoinAction =
  | { kind: 'request'; code: string }
  | { kind: 'withdraw'; requestId: string }
  | { kind: 'decide'; campaignId: string; requestId: string; accept: boolean }
  | { kind: 'renew'; campaignId: string; generation: number }
  | { kind: 'decide-all'; campaignId: string }
export type JoinActionResult =
  | { kind: 'request'; result: JoinRequestResult }
  | { kind: 'withdraw' }
  | { kind: 'decide'; result: JoinDecision }
  | { kind: 'renew'; result: JoinCode }
  | { kind: 'decide-all'; result: JoinDecideAll }

/** Ask to join, withdraw, accept or refuse (one or all), renew the code. Failures are `JoinError`s. */
export function useJoinAction() {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (action: JoinAction): Promise<JoinActionResult> => {
      if (!navigator.onLine) throw new JoinError('offline')
      if (!userId || controller?.getSnapshot().user?.id !== userId)
        throw new JoinError('unavailable')
      const repo = await repository()
      if (controller?.getSnapshot().user?.id !== userId) throw new JoinError('unavailable')
      switch (action.kind) {
        case 'request':
          return { kind: 'request', result: await repo.request(action.code) }
        case 'withdraw':
          await repo.withdraw(action.requestId)
          return { kind: 'withdraw' }
        case 'decide':
          return { kind: 'decide', result: await repo.decide(action.requestId, action.accept) }
        case 'renew':
          return {
            kind: 'renew',
            result: await repo.renewCode(action.campaignId, action.generation),
          }
        case 'decide-all':
          return { kind: 'decide-all', result: await repo.decideAll(action.campaignId) }
      }
    },
    onSuccess: async (done, action) => {
      if (!userId || controller?.getSnapshot().user?.id !== userId) return
      // Marked stale, not refetched: a preview read is a recorded attempt.
      void cache.invalidateQueries({ queryKey: joinPreviewScope(userId), refetchType: 'none' })
      switch (done.kind) {
        case 'request':
          await Promise.all([
            cache.invalidateQueries({ queryKey: myJoinRequestsKey(userId) }),
            // A code that makes the viewer a member at once changes the list of tables.
            done.result.status === 'member'
              ? cache.invalidateQueries({ queryKey: ['private', userId, 'campaigns'] })
              : undefined,
          ])
          return
        case 'withdraw':
          await cache.invalidateQueries({ queryKey: myJoinRequestsKey(userId) })
          return
        case 'decide':
        case 'decide-all': {
          const campaignId = done.result.campaign_id
          const entered =
            done.kind === 'decide'
              ? done.result.status === 'accepted'
              : done.result.accepted.length > 0
          await Promise.all([
            cache.invalidateQueries({ queryKey: joinRequestsScope(userId, campaignId) }),
            entered
              ? cache.invalidateQueries({
                  queryKey: [...campaignScope(userId, campaignId), 'members'],
                })
              : undefined,
            // RYT-255: the landing's prep facts and unlinked Players follow a decision.
            cache.invalidateQueries({
              queryKey: [...campaignScope(userId, campaignId), 'dm-home'],
            }),
          ])
          return
        }
        case 'renew':
          if (action.kind === 'renew')
            cache.setQueryData(joinCodeKey(userId, action.campaignId), done.result)
          return
      }
    },
  })
}

/** Accepted requests whose arrival already refreshed the list of tables, per query client. */
const arrived = new WeakMap<QueryClient, Set<string>>()

/**
 * Realtime for a screen that needs the answer now: the waiting Player (`user_id`) or the DM of one
 * table (`campaign_id`). Any signal, and every (re)subscription, refetches the authoritative RPC;
 * while the channel is down the queries poll every 5 s. Pass `null` while there is nothing to
 * watch (signed out, demo, no table yet).
 */
export function useJoinSignals(
  scope: JoinScope | null,
  /** False for a layer that only tells: realtime, and a 60 s poll while the channel is down. */
  urgent = true,
) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  const kind = scope?.kind
  const subject = scope ? (scope.kind === 'player' ? scope.userId : scope.campaignId) : null
  useEffect(() => {
    if (!userId || !kind || !subject || config.VITE_DATA_MODE !== 'supabase') return
    const target: JoinScope =
      kind === 'player' ? { kind, userId: subject } : { kind, campaignId: subject }
    // A Player only watches their own requests.
    if (target.kind === 'player' && target.userId !== userId) return
    const unwatch = urgent ? watch(joinChannelKey(target)) : () => {}
    let cancelled = false
    let unsubscribe: (() => void) | undefined
    const changed = async () => {
      if (cancelled || controller?.getSnapshot().user?.id !== userId) return
      if (target.kind === 'dm') {
        await cache.invalidateQueries({ queryKey: joinRequestsScope(userId, target.campaignId) })
        return
      }
      await cache.invalidateQueries({ queryKey: myJoinRequestsKey(userId) })
      // A decision that lets the Player in adds a table to their list.
      const rows = cache.getQueryData<MyJoinRequest[]>(myJoinRequestsKey(userId)) ?? []
      const seen = arrived.get(cache) ?? new Set<string>()
      arrived.set(cache, seen)
      const fresh = rows.filter((row) => row.status === 'accepted' && !seen.has(row.id))
      for (const row of fresh) seen.add(row.id)
      if (fresh.length > 0)
        await cache.invalidateQueries({ queryKey: ['private', userId, 'campaigns'] })
    }
    void repository()
      .then((repo) => {
        if (!cancelled) unsubscribe = repo.subscribe(target, () => void changed())
      })
      .catch(() => {
        // Polling keeps the state fresh without realtime.
      })
    return () => {
      cancelled = true
      unwatch()
      unsubscribe?.()
    }
  }, [userId, kind, subject, urgent, cache, controller])
}
