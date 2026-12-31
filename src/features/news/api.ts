import { useEffect, useRef } from 'react'
import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { config } from '@/shared/lib/config'
import { liveChannelUp, livePollInterval } from '@/shared/lib/live-poll'
import { loadPart } from '@/shared/lib/failed-parts'
import type { NewsRepository } from './data/repository'
import { dropPendingMark, pendingMarks, savePendingMark } from './data/pending-mark'
import { flattenPages } from './domain/group'
import {
  emptySummary,
  newsChannelKey,
  NewsError,
  type NewsModule,
  type NewsPage,
  type NewsRow,
  type NewsSummary,
} from './domain/news'
import {
  afterCardShown,
  afterMarkSeen,
  afterModuleSeen,
  mergeWhileMarking,
  rowsAfterCardShown,
  updateSummary,
} from './domain/summary'

/**
 * RYT-254: what reached the signed-in Player. Live data mode only (the demo has no campaign
 * routes). Every read and mark answers about the caller only; the database decides what they see.
 */
async function repository(): Promise<NewsRepository> {
  if (config.VITE_DATA_MODE !== 'supabase') throw new NewsError('unavailable')
  const [{ getSupabase }, { createNewsRepository }] = await loadPart(() =>
    Promise.all([import('@/shared/api/supabase'), import('./data/repository')]),
  )
  return createNewsRepository(
    getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!),
  )
}

export const newsScope = (userId: string) => ['private', userId, 'news'] as const
export const newsListKey = (userId: string, campaignId: string) =>
  [...newsScope(userId), campaignId, 'list'] as const
export const newsSummaryKey = (userId: string, campaignId: string | null) =>
  [...newsScope(userId), 'summary', campaignId ?? 'all'] as const

/** Campaigns with a mark on its way, per account: their summary reads keep the cached entry. */
const marking = new Map<string, number>()
const markKey = (userId: string, campaignId: string) => `${userId}:${campaignId}`
function beginMark(userId: string, campaignId: string) {
  const key = markKey(userId, campaignId)
  marking.set(key, (marking.get(key) ?? 0) + 1)
  return () => {
    const left = (marking.get(key) ?? 0) - 1
    if (left > 0) marking.set(key, left)
    else marking.delete(key)
  }
}
const markingFor = (userId: string) => {
  const prefix = `${userId}:`
  return new Set(
    [...marking.keys()]
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length)),
  )
}

async function flushPendingMarks(repo: NewsRepository, userId: string, campaignId: string | null) {
  for (const mark of pendingMarks(userId)) {
    if (campaignId !== null && mark.campaignId !== campaignId) continue
    try {
      await repo.markSeen(mark.campaignId, mark.until)
      dropPendingMark(userId, mark)
    } catch {
      // Kept for the next read.
    }
  }
}

/** 20 s while the live channel is down, 60 s while it carries the signals (Q8). */
const summaryPollMs = (userId: string) =>
  livePollInterval(liveChannelUp(newsChannelKey(userId)), 20_000)

/**
 * Counts for the bell, the bar dots and the loot card (one campaign), or for the hub (`null`:
 * every campaign in one call). Always a list; a campaign without rows answers zeros.
 */
export const newsSummaryQuery = (userId: string, campaignId: string | null) =>
  queryOptions({
    queryKey: newsSummaryKey(userId, campaignId),
    queryFn: async ({ signal, client, queryKey }) => {
      const repo = await repository()
      // A mark left when the page was hidden with the tray open goes first, so what was on
      // screen then is not counted again.
      await flushPendingMarks(repo, userId, campaignId)
      const fetched = await repo.summary(campaignId, signal)
      const complete =
        campaignId === null || fetched.some((entry) => entry.campaign_id === campaignId)
          ? fetched
          : [...fetched, emptySummary(campaignId)]
      return mergeWhileMarking(
        complete,
        client.getQueryData<NewsSummary[]>(queryKey),
        markingFor(userId),
      )
    },
    refetchInterval: () => summaryPollMs(userId),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  })

/** The tray: pages of 50 inside the last 30 days, newest first. */
export const newsListQuery = (userId: string, campaignId: string) =>
  infiniteQueryOptions({
    queryKey: newsListKey(userId, campaignId),
    queryFn: async ({ signal, pageParam }): Promise<NewsPage> =>
      (await repository()).list(campaignId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore,
    // Opening the tray reads again (the app's default keeps data fresh for 30 s): its marks and
    // what it marks as seen come from this opening's read, never from an older one.
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  })

const live = () => config.VITE_DATA_MODE === 'supabase'

/** One campaign's counts. Disabled (offline, the kept shell, a DM) it still answers the cache. */
export function useNewsSummary(campaignId: string | undefined, enabled = true) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  return useQuery({
    ...newsSummaryQuery(userId, campaignId ?? ''),
    enabled: enabled && live() && userId !== '' && !!campaignId,
    select: (list) =>
      list.find((entry) => entry.campaign_id === campaignId) ?? emptySummary(campaignId ?? ''),
  })
}

/** Every campaign's counts, for the hub (N11). */
export function useNewsSummaries(enabled = true) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  return useQuery({
    ...newsSummaryQuery(userId, null),
    enabled: enabled && live() && userId !== '',
  })
}

/** The tray's rows; `rows` is every loaded page flattened, newest first without duplicates. */
export function useNewsList(campaignId: string, enabled = true) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  return useInfiniteQuery({
    ...newsListQuery(userId, campaignId),
    enabled: enabled && live() && userId !== '',
    select: (data) => ({ ...data, rows: flattenPages(data.pages) }),
  })
}

const cachedRows = (cache: QueryClient, userId: string, campaignId: string) => {
  const data = cache.getQueryData<InfiniteData<NewsPage>>(newsListKey(userId, campaignId))
  return data ? data.pages.flatMap((page) => page.rows) : undefined
}

type Snapshot = { skipped: false; done: () => void; saved: [readonly unknown[], unknown][] }
type Context = Snapshot | { skipped: true }

function useMarkGuard() {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  const same = () => !!userId && controller?.getSnapshot().user?.id === userId
  /** Cancels reads in flight, saves the caches it will touch and applies the optimistic change. */
  async function prepare(
    campaignId: string,
    change: (summary: NewsSummary, rows: NewsRow[] | undefined) => NewsSummary,
    rowsChange?: (rows: readonly NewsRow[]) => NewsRow[],
  ): Promise<Context> {
    // Offline nothing is sent and nothing is queued: the next opening marks again.
    if (!navigator.onLine || !userId || !same()) return { skipped: true }
    const done = beginMark(userId, campaignId)
    const keys = [
      newsSummaryKey(userId, campaignId),
      newsSummaryKey(userId, null),
      newsListKey(userId, campaignId),
    ]
    await Promise.all(keys.map((queryKey) => cache.cancelQueries({ queryKey, exact: true })))
    const saved = keys.map(
      (queryKey) => [queryKey, cache.getQueryData(queryKey)] as [readonly unknown[], unknown],
    )
    const rows = cachedRows(cache, userId, campaignId)
    for (const key of [newsSummaryKey(userId, campaignId), newsSummaryKey(userId, null)])
      cache.setQueryData<NewsSummary[]>(key, (list) =>
        list ? updateSummary(list, campaignId, (entry) => change(entry, rows)) : list,
      )
    if (rowsChange)
      cache.setQueryData<InfiniteData<NewsPage>>(newsListKey(userId, campaignId), (data) =>
        data
          ? { ...data, pages: data.pages.map((page) => ({ ...page, rows: rowsChange(page.rows) })) }
          : data,
      )
    return { skipped: false, done, saved }
  }
  function rollback(context: Context | undefined) {
    if (!context || context.skipped || !same()) return
    for (const [queryKey, data] of context.saved) cache.setQueryData(queryKey, data)
  }
  /** Ends the mark and reads the truth; the open tray's list is only marked stale (it keeps its
   * "new" marks for this opening and reads again when opened next). */
  async function settle(context: Context | undefined, campaignId: string) {
    if (!context || context.skipped) return
    context.done()
    if (!userId || !same()) return
    await Promise.all([
      cache.invalidateQueries({ queryKey: newsSummaryKey(userId, campaignId), exact: true }),
      cache.invalidateQueries({ queryKey: newsSummaryKey(userId, null), exact: true }),
      cache.invalidateQueries({
        queryKey: newsListKey(userId, campaignId),
        exact: true,
        refetchType: 'none',
      }),
    ])
  }
  async function send<T>(call: (repo: NewsRepository) => Promise<T>) {
    if (!navigator.onLine) throw new NewsError('offline')
    if (!same()) throw new NewsError('unavailable')
    return call(await repository())
  }
  return { prepare, rollback, settle, send }
}

/** Opening the tray (N7): marks what it showed, up to the newest `updated_at` on screen. */
export function useMarkNewsSeen() {
  const guard = useMarkGuard()
  return useMutation<number, Error, { campaignId: string; shownUntil: string }, Context>({
    retry: false,
    networkMode: 'always',
    onMutate: ({ campaignId, shownUntil }) =>
      guard.prepare(campaignId, (summary, rows) => afterMarkSeen(summary, rows, shownUntil)),
    mutationFn: ({ campaignId, shownUntil }) =>
      guard.send((repo) => repo.markSeen(campaignId, shownUntil)),
    onError: (_error, _input, context) => guard.rollback(context),
    onSettled: (_data, _error, { campaignId }, context) => guard.settle(context, campaignId),
  })
}

/** Entering a module (N7) clears its bar dot. */
export function useMarkModuleSeen() {
  const guard = useMarkGuard()
  return useMutation<void, Error, { campaignId: string; module: NewsModule }, Context>({
    retry: false,
    networkMode: 'always',
    onMutate: ({ campaignId, module }) =>
      guard.prepare(campaignId, (summary) => afterModuleSeen(summary, module)),
    mutationFn: ({ campaignId, module }) =>
      guard.send((repo) => repo.markModuleSeen(campaignId, module)),
    onError: (_error, _input, context) => guard.rollback(context),
    onSettled: (_data, _error, { campaignId }, context) => guard.settle(context, campaignId),
  })
}

/** The loot card closed (N4): it never shows again for these rows, which also count as seen. */
export function useMarkCardShown() {
  const guard = useMarkGuard()
  return useMutation<void, Error, { campaignId: string; ids: readonly string[] }, Context>({
    retry: false,
    networkMode: 'always',
    onMutate: ({ campaignId, ids }) =>
      guard.prepare(
        campaignId,
        (summary, rows) => afterCardShown(summary, rows, ids),
        (rows) => rowsAfterCardShown(rows, ids),
      ),
    mutationFn: ({ campaignId, ids }) => guard.send((repo) => repo.markCardShown(campaignId, ids)),
    onError: (_error, _input, context) => guard.rollback(context),
    onSettled: (_data, _error, { campaignId }, context) => guard.settle(context, campaignId),
  })
}

/**
 * Clears a module's dot when its screen is visited, only while the summary lists it, so a visit
 * without news sends nothing. Call it from the module's page with `enabled` false for a DM.
 */
export function useModuleSeenOnVisit(campaignId: string, module: NewsModule, enabled = true) {
  const summary = useNewsSummary(campaignId, enabled)
  const mark = useMarkModuleSeen()
  const listed = enabled && (summary.data?.modules.includes(module) ?? false)
  const latest = summary.data?.latest_at ?? null
  const sent = useRef<string | null>(null)
  const { mutate } = mark
  useEffect(() => {
    if (!listed) return
    const key = `${campaignId}:${module}:${latest ?? ''}`
    if (sent.current === key) return
    sent.current = key
    mutate({ campaignId, module })
  }, [listed, latest, campaignId, module, mutate])
}

/**
 * One live channel per account (`news:<userId>`): a signal refetches that campaign's counts and,
 * if mounted, its tray; a (re)subscription refetches every news query. Mount it once, in the
 * signed-in shell; `enabled` false offline or in the demo.
 */
export function useNewsSignals(enabled = true) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  useEffect(() => {
    if (!enabled || !userId || !live()) return
    let cancelled = false
    let unsubscribe: (() => void) | undefined
    const changed = (campaignId: string | null) => {
      if (cancelled || controller?.getSnapshot().user?.id !== userId) return
      if (campaignId === null) {
        void cache.invalidateQueries({ queryKey: newsScope(userId) })
        return
      }
      void cache.invalidateQueries({ queryKey: newsSummaryKey(userId, campaignId), exact: true })
      void cache.invalidateQueries({ queryKey: newsSummaryKey(userId, null), exact: true })
      void cache.invalidateQueries({ queryKey: newsListKey(userId, campaignId), exact: true })
    }
    void repository()
      .then((repo) => {
        if (!cancelled) unsubscribe = repo.subscribe(userId, changed)
      })
      .catch(() => {
        // The summary polls every 20 s without realtime.
      })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [enabled, userId, cache, controller])
}

/**
 * N5: the modules of a campaign with news the Player has not visited, for the bar dots. Pass
 * `player` false for a DM, the Player preview and a kept campaign shell (the last count read
 * still draws offline).
 */
export function useNewsDots(campaignId: string | undefined, player: boolean, offline = false) {
  const summary = useNewsSummary(campaignId, player && !offline)
  return player ? (summary.data?.modules ?? []) : []
}

/**
 * Marks what an opening of the tray showed when it ends without closing (the page hidden, the
 * layer leaving): kept on the device first, sent now, forgotten once delivered.
 */
export function useMarkOnLeave() {
  const { state } = useAuth()
  const userId = state.user?.id
  const mark = useMarkNewsSeen()
  const { mutate } = mark
  return (campaignId: string, until: string) => {
    if (!userId) return
    savePendingMark(userId, { campaignId, until })
    mutate(
      { campaignId, shownUntil: until },
      { onSuccess: () => dropPendingMark(userId, { campaignId, until }) },
    )
  }
}
