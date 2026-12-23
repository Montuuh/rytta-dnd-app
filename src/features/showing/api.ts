import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import type { ShowWhat } from '@/shared/api/show-functions'
import { config } from '@/shared/lib/config'
import {
  liveChannelUp,
  liveStatePollMs,
  livePollInterval,
  slowPollMs,
} from '@/shared/lib/live-poll'
import type { Showable } from '@/shared/ui/show-context'
import { client } from './data/client'
import { copyPicture, photoSender, shownSeconds, shownUrl } from './data/files'
import { createPreparing, type PrepareReason, type Preparing } from './data/preparing'
import type { ShowingRepository } from './data/repository'
import { createRequestIds } from './data/request-ids'
import {
  ShowError,
  type DmShows,
  type MyShow,
  type PreparedFile,
  type TableShowing,
} from './domain/shows'

async function repository(): Promise<ShowingRepository> {
  const [db, { createShowingRepository }] = await Promise.all([
    client(),
    import('./data/repository'),
  ])
  return createShowingRepository(db)
}
const live = () => config.VITE_DATA_MODE === 'supabase'

/** The Player's crosses campaigns, as Novedades does; the rest sits under the campaign. */
export const myShowsKey = (userId: string) => ['private', userId, 'shows'] as const
export const campaignShowsKey = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'shows'] as const
const partKey = (userId: string, campaignId: string, part: 'dm' | 'table' | 'wall') =>
  [...campaignShowsKey(userId, campaignId), part] as const

const channelUp = (userId: string) => liveChannelUp(`shows:${userId}`)
const watched = {
  staleTime: 0,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  retry: 1,
} as const

export const myShowsQuery = (userId: string) =>
  queryOptions({
    ...watched,
    queryKey: myShowsKey(userId),
    queryFn: async ({ signal }) => (await repository()).mine(signal),
    refetchInterval: () => livePollInterval(channelUp(userId), 10_000),
  })

export const dmShowsQuery = (userId: string, campaignId: string) =>
  queryOptions({
    ...watched,
    queryKey: partKey(userId, campaignId, 'dm'),
    queryFn: async ({ signal }) => (await repository()).dm(campaignId, signal),
    refetchInterval: ({ state }) => (state.data?.live.length ? liveStatePollMs : slowPollMs),
  })

const useUserId = () => useAuth().state.user?.id ?? ''

/** What is being shown to the signed-in person, in every campaign where they are a Player. */
export function useMyShows(enabled = true): UseQueryResult<MyShow[]> {
  const userId = useUserId()
  return useQuery({ ...myShowsQuery(userId), enabled: enabled && live() && userId !== '' })
}

/** For the DM: what is being shown and the faces to choose from. */
export function useDmShows(campaignId: string | null): UseQueryResult<DmShows> {
  const userId = useUserId()
  return useQuery({
    ...dmShowsQuery(userId, campaignId ?? ''),
    enabled: live() && userId !== '' && campaignId !== null,
  })
}

/** What the table screen draws over the map: only what is for everybody. */
export function useTableShow(campaignId: string): UseQueryResult<TableShowing | null> {
  const userId = useUserId()
  return useQuery({
    ...watched,
    queryKey: partKey(userId, campaignId, 'table'),
    queryFn: async ({ signal }) => (await repository()).table(campaignId, signal),
    refetchInterval: () => livePollInterval(channelUp(userId), 5000),
    enabled: live() && userId !== '',
  })
}

/** "Mostrado": newest first, by pages. `items` is every page read, flat. */
export function useShown(campaignId: string, enabled = true) {
  const userId = useUserId()
  return useInfiniteQuery({
    queryKey: partKey(userId, campaignId, 'wall'),
    queryFn: async ({ signal, pageParam }) =>
      (await repository()).shown(campaignId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before,
    select: (data) => ({ ...data, items: data.pages.flatMap(({ items }) => items) }),
    enabled: enabled && live() && userId !== '',
    retry: 1,
  })
}

/**
 * One channel per account: a signal says that something changed, never what. Mount it once, where
 * the shows of the screen are drawn.
 */
export function useShowSignals(enabled = true) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  useEffect(() => {
    if (!enabled || !userId || !live()) return
    let cancelled = false
    let unsubscribe: (() => void) | undefined
    const changed = (campaignId: string | null) => {
      if (cancelled || controller?.getSnapshot().user?.id !== userId) return
      void cache.invalidateQueries({ queryKey: myShowsKey(userId) })
      if (campaignId)
        void cache.invalidateQueries({ queryKey: campaignShowsKey(userId, campaignId) })
      else
        void cache.invalidateQueries({
          queryKey: ['private', userId, 'campaign'],
          predicate: ({ queryKey }) => queryKey[4] === 'shows',
        })
    }
    void repository()
      .then((repo) => {
        if (!cancelled) unsubscribe = repo.subscribe(userId, changed)
      })
      .catch(() => {
        // The reads go on without realtime, more often.
      })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [enabled, userId, cache, controller])
}

/** A read link of something shown. It is not renewed while on screen, which would start the picture
 * again: when an old one fails to load, call `refetch`. */
export function useShownUrl(path: string | null | undefined) {
  const userId = useUserId()
  return useQuery({
    queryKey: ['private', userId, 'shown-picture', path],
    queryFn: () => shownUrl(path!),
    enabled: Boolean(path) && userId !== '',
    staleTime: shownSeconds * 800,
    gcTime: shownSeconds * 900,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
}

function useWrites() {
  const { state, controller } = useAuth()
  const userId = state.user?.id ?? ''
  const cache = useQueryClient()
  const same = () => userId !== '' && controller?.getSnapshot().user?.id === userId
  async function send<T>(call: (repo: ShowingRepository) => Promise<T>) {
    if (!navigator.onLine) throw new ShowError('offline')
    if (!same()) throw new ShowError('forbidden')
    try {
      return await call(await repository())
    } catch (error) {
      if (error instanceof ShowError) throw error
      throw new ShowError(navigator.onLine ? 'unavailable' : 'offline')
    }
  }
  return { userId, cache, same, send }
}
const once = { retry: false, networkMode: 'always' } as const

/** The DM shows something. A repeated press or a retry of the same is one request. */
export function useShowToTable(campaignId: string) {
  const { userId, cache, same, send } = useWrites()
  const ids = useRef<ReturnType<typeof createRequestIds> | null>(null)
  const dmKey = partKey(userId, campaignId, 'dm')
  return useMutation<
    DmShows,
    ShowError,
    { what: ShowWhat; people: string[] | null; keep: boolean }
  >({
    ...once,
    mutationFn: async (input) => {
      ids.current ??= createRequestIds()
      const requestId = ids.current.idFor(input)
      const answer = await send((repo) => repo.show(campaignId, { ...input, requestId }))
      ids.current.done(requestId)
      return answer
    },
    onSuccess: async (answer) => {
      if (!same()) return
      // A read that left before would bring back what there was.
      await cache.cancelQueries({ queryKey: dmKey })
      cache.setQueryData<DmShows>(dmKey, answer)
      void cache.invalidateQueries({ queryKey: partKey(userId, campaignId, 'wall') })
    },
    onError: ({ reason }) => {
      if (!same() || reason === 'offline') return
      const reading = cache.invalidateQueries({ queryKey: dmKey })
      // The refusal speaks of the faces, so it waits for the new ones.
      if (reason === 'people') return reading
    },
  })
}

const useEnding = (
  campaignId: string,
  end: (repo: ShowingRepository, showId: string) => Promise<void>,
) => {
  const { userId, cache, same, send } = useWrites()
  return useMutation<void, ShowError, string>({
    ...once,
    mutationFn: (showId) => send((repo) => end(repo, showId)),
    onSettled: async () => {
      if (same()) await cache.invalidateQueries({ queryKey: campaignShowsKey(userId, campaignId) })
    },
  })
}
/** The DM: closes it on every phone. */
export const useStopShowing = (campaignId: string) =>
  useEnding(campaignId, (repo, showId) => repo.stop(campaignId, showId))
/** The DM: takes it away, also from whoever kept it. */
export const useRemoveShown = (campaignId: string) =>
  useEnding(campaignId, (repo, showId) => repo.remove(campaignId, showId))

/** The Player has it on screen, or has closed it. */
export function useMarkShow() {
  const { userId, cache, same, send } = useWrites()
  const queryKey = myShowsKey(userId)
  return useMutation<void, ShowError, { showId: string; closed: boolean }>({
    networkMode: 'always',
    retry: (failures, { reason }) => reason === 'unavailable' && failures < 2,
    mutationFn: ({ showId, closed }) => send((repo) => repo.mark(showId, closed)),
    onSuccess: async (_done, { showId, closed }) => {
      if (!same()) return
      await cache.cancelQueries({ queryKey })
      cache.setQueryData<MyShow[]>(queryKey, (shows) =>
        shows?.map((show) =>
          show.id === showId ? { ...show, opened: true, closed: show.closed || closed } : show,
        ),
      )
    },
  })
}

export type Prepared = {
  /** `none`: words alone. */
  state: 'none' | Preparing['state']
  progress: number | null
  reason: PrepareReason | null
  /** The file, now or when it comes; null for words alone. Rejects if it fails. */
  ready(): Promise<PreparedFile | null>
  retry(): void
}

const nothing: Preparing = { state: 'working', progress: null, reason: null }
const noFile = () => () => {}
type What = Showable | File | null
/** The same picture described again is not another one. */
const identity = (what: What) =>
  what === null || what instanceof File ? what : `${what.source.bucket}|${what.source.full}`
const jobFor = (campaignId: string, what: What) =>
  what === null
    ? null
    : createPreparing(
        what instanceof File ? photoSender(campaignId, what) : () => copyPicture(campaignId, what),
      )

/** The file of what is about to be shown, made ready from the moment this is mounted. */
export function usePrepared(campaignId: string, what: What): Prepared {
  const key = identity(what)
  const [held, setHeld] = useState(() => ({ key, campaignId, job: jobFor(campaignId, what) }))
  if (held.key !== key || held.campaignId !== campaignId)
    setHeld({ key, campaignId, job: jobFor(campaignId, what) })
  const { job } = held
  useEffect(() => {
    if (!job) return
    job.start()
    return () => job.drop()
  }, [job])
  const view = useSyncExternalStore(job?.subscribe ?? noFile, job?.snapshot ?? (() => nothing))
  return {
    ...view,
    state: job ? view.state : 'none',
    ready: () => (job ? job.ready() : Promise.resolve(null)),
    retry: () => job?.retry(),
  }
}
