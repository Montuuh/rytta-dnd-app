import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  queryOptions,
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type InfiniteData,
  type UseQueryResult,
} from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { config } from '@/shared/lib/config'
import {
  liveChannelUp,
  liveStatePollMs,
  livePollInterval,
  slowPollMs,
} from '@/shared/lib/live-poll'
import { newRequestId } from '@/shared/lib/request-id'
import type { Showable, ShowCard } from '@/shared/ui/show-context'
import { loadPart } from '@/shared/lib/failed-parts'
import { client } from './data/client'
import { createPreparing, PrepareError, type PrepareReason, type Preparing } from './data/preparing'
import type { ShowingRepository, ShowInput } from './data/repository'
import { newShow } from './domain/content'
import { arrivedShow, fateOf, knownAfter } from './domain/sending'
import { cardContent, cardPicture } from './domain/showable'
import { changedCampaigns } from './domain/place'
import { takesItsPlace } from './domain/words'
import {
  ShowError,
  shownSeconds,
  type DmShows,
  type LiveShow,
  type MyShow,
  type PaperKind,
  type PreparedFile,
  type ShownPage,
  type ShowReason,
  type TableShowing,
} from './domain/shows'

async function repository(): Promise<ShowingRepository> {
  const [db, { createShowingRepository }] = await Promise.all([
    client(),
    loadPart(() => import('./data/repository')),
  ])
  return createShowingRepository(db)
}
/** The encoder and the uploads: only for whoever has a picture to prepare or to draw. */
const files = () => loadPart(() => import('./data/files'))
const live = () => config.VITE_DATA_MODE === 'supabase'

/** The Player's crosses campaigns, as Novedades does; the rest sits under the campaign. */
export const myShowsKey = (userId: string) => ['private', userId, 'shows'] as const
export const campaignShowsKey = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'shows'] as const
const partKey = (userId: string, campaignId: string, part: 'dm' | 'table' | 'wall') =>
  [...campaignShowsKey(userId, campaignId), part] as const

/** What Crónicas read of a campaign: its shelf says whether there is something kept in the Album. The key
 * is that feature's own, which imports this one; api.test.ts holds them together. */
export const shelfKey = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'chronicles'] as const
/** When a signal last had the shelf read again, so the answer that follows it does not repeat it. */
const shelfAsked = new Map<string, number>()
function refreshShelf(cache: QueryClient, userId: string, campaignId: string) {
  shelfAsked.set(`${userId}|${campaignId}`, Date.now())
  // Only what is on screen is asked for; the rest is read when it is opened.
  void cache.invalidateQueries({ queryKey: shelfKey(userId, campaignId), exact: true })
}

const channelUp = (userId: string) => liveChannelUp(`shows:${userId}`)
const watched = {
  staleTime: 0,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  retry: 1,
} as const

/** When the read that is known left. Its answer may land much later, on a phone that slept meanwhile. */
const readLeft = new Map<string, number>()
export const myShowsReadAt = (userId: string) => readLeft.get(userId) ?? 0

export const myShowsQuery = (userId: string) =>
  queryOptions({
    ...watched,
    queryKey: myShowsKey(userId),
    queryFn: async ({ signal }) => {
      const left = Date.now()
      const shows = await (await repository()).mine(signal)
      if (!signal.aborted) readLeft.set(userId, left)
      return shows
    },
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
      if (campaignId) {
        void cache.invalidateQueries({ queryKey: campaignShowsKey(userId, campaignId) })
        refreshShelf(cache, userId, campaignId)
      } else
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

/**
 * Without the channel nothing says that something changed but the next answer: what came or went
 * renews the wall and the shelf of its campaign.
 */
export function useShowsFollowed(shows: readonly MyShow[] | undefined) {
  const userId = useUserId()
  const cache = useQueryClient()
  const before = useRef<readonly MyShow[] | null>(null)
  useEffect(() => {
    if (!shows) return
    const last = before.current
    before.current = shows
    if (!last || userId === '') return
    for (const campaignId of changedCampaigns(last, shows)) {
      void cache.invalidateQueries({ queryKey: partKey(userId, campaignId, 'wall') })
      const asked = shelfAsked.get(`${userId}|${campaignId}`) ?? 0
      if (Date.now() - asked > 5000) refreshShelf(cache, userId, campaignId)
    }
  }, [shows, userId, cache])
}

/** A read link of something shown. It is not renewed while on screen, which would start the picture
 * again: when an old one fails to load, call `refetch`. */
export function useShownUrl(path: string | null | undefined) {
  const userId = useUserId()
  return useQuery({
    queryKey: ['private', userId, 'shown-picture', path],
    queryFn: async () => (await files()).shownUrl(path!),
    enabled: Boolean(path) && userId !== '',
    staleTime: shownSeconds * 800,
    gcTime: shownSeconds * 900,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
}

/** The picture that is about to be shown, on the DM's own screen, when it comes without an address or
 * with one that has run out. */
export function useSourceUrl(what: Showable | null) {
  const userId = useUserId()
  return useQuery({
    queryKey: ['private', userId, 'show-source', what?.source.bucket, what?.source.full],
    queryFn: async () => (await files()).addressOf(what!.source),
    enabled: what !== null && what.src === null && userId !== '',
    // They are signed for a minute, and only read here.
    staleTime: 45_000,
    gcTime: 50_000,
    refetchOnWindowFocus: false,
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

type Sent<Screen> = {
  input: ShowInput
  screen: Screen
  before: ReadonlySet<string> | null
  /** The last time it left. */
  at: number
}
/** What left and has no answer yet, by who sent it and what it is. It outlives the sheet. */
const unanswered = new Map<string, Sent<unknown>>()
/** How long the list is waited for, to see whether what had no answer is there. */
const lookMs = 6000

/** What the DM writes, and may change after sending it. */
const written: ReadonlySet<string> = new Set<PaperKind>(['letter', 'note', 'poster'])

const idsOf = (state: DmShows | undefined) =>
  state ? new Set(state.live.map(({ id }) => id)) : null

/** Sends one request and says what is known of it. Shared by the sheet and the events of the map. */
function useSender(campaignId: string) {
  const { userId, cache, same, send } = useWrites()
  const dmKey = partKey(userId, campaignId, 'dm')
  const known = () => cache.getQueryData<DmShows>(dmKey)
  const fateHere = (sent: Sent<unknown>) =>
    fateOf(sent, { now: known(), readAt: cache.getQueryState(dmKey)?.dataUpdatedAt ?? 0 })
  /** What was sent from there without an answer, whatever became of it. */
  const lostAt = (place: string) => {
    const sent = unanswered.get(`${userId}:${campaignId}:${place}`)
    return sent && { sent, fate: fateHere(sent) }
  }
  /** What is still held of it; `arrived` when it is among what is shown; null without anything. */
  const heldAt = <Screen>(place: string): Sent<Screen> | 'arrived' | null => {
    const key = `${userId}:${campaignId}:${place}`
    const sent = unanswered.get(key) as Sent<Screen> | undefined
    if (!sent) return null
    const fate = fateHere(sent)
    if (fate === 'doubt') return sent
    unanswered.delete(key)
    return fate === 'arrived' ? fate : null
  }
  /** Words written before these that may have been read: they had no answer. */
  const earlier = (place: string) => {
    const mine = `${userId}:${campaignId}:`
    return [...unanswered].filter(
      ([key, sent]) =>
        key.startsWith(mine) &&
        key !== mine + place &&
        'kind' in sent.input.what &&
        written.has(sent.input.what.kind) &&
        fateHere(sent) !== 'over',
    )
  }
  /** The list as it is now, or null when it does not come in time. */
  const look = async () => {
    if (!navigator.onLine) return null
    const reading = cache
      .fetchQuery({ ...dmShowsQuery(userId, campaignId), staleTime: 0, retry: false })
      .catch(() => null)
    return Promise.race([
      reading,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), lookMs)),
    ])
  }
  /** Answers the show it became, when the list tells which one it is. */
  const post = async (
    place: string,
    sent: Sent<unknown>,
    doubt: boolean,
  ): Promise<LiveShow | null> => {
    const key = `${userId}:${campaignId}:${place}`
    unanswered.set(key, { ...sent, at: Date.now() })
    try {
      const answer = await send((repo) => repo.show(campaignId, sent.input))
      unanswered.delete(key)
      const became = arrivedShow(sent.input, sent.before, answer)
      if (!same()) return became
      // A read that left before would bring back what there was.
      await cache.cancelQueries({ queryKey: dmKey })
      cache.setQueryData<DmShows>(dmKey, answer)
      void cache.invalidateQueries({ queryKey: partKey(userId, campaignId, 'wall') })
      return became
    } catch (error) {
      const reason = knownAfter(doubt, error instanceof ShowError ? error.reason : 'unavailable')
      if (reason !== 'lost') unanswered.delete(key)
      if (same() && reason !== 'offline') {
        const now = await look()
        const became = reason === 'lost' && now && arrivedShow(sent.input, sent.before, now)
        if (became) {
          unanswered.delete(key)
          void cache.invalidateQueries({ queryKey: partKey(userId, campaignId, 'wall') })
          return became
        }
      }
      throw new ShowError(reason)
    }
  }
  const make = <Screen>(input: Omit<ShowInput, 'requestId'>, screen: Screen): Sent<Screen> => ({
    input: { ...input, requestId: newRequestId() },
    screen,
    before: idsOf(known()),
    at: Date.now(),
  })
  return { heldAt, lostAt, earlier, post, make }
}

type SendState = {
  /** `waiting`: pressed, and the file is still on its way. `sent`: the request has left. */
  phase: 'idle' | 'waiting' | 'sent'
  failure: ShowReason | null
  /** Changes with each failure, so that it is said again. */
  failures: number
}
/**
 * "Mostrar a": shows it once. A second press while it is on its way does nothing. While there is no
 * answer (`lost`) the same request is the only one that can be sent, and `held` is what was on the
 * screen when it left, also after closing the sheet and opening it again.
 */
export function useSendShow<Screen>(campaignId: string, place: string) {
  const { heldAt, earlier, post, make } = useSender(campaignId)
  const [start] = useState(() => {
    const before = heldAt<Screen>(place)
    const arrived = before === 'arrived'
    const others = earlier(place).map(([key]) => key)
    return { held: arrived ? null : before, others, former: arrived || others.length > 0 }
  })
  const [held, setHeld] = useState(start.held)
  const [state, setState] = useState<SendState>({
    phase: 'idle',
    failure: held ? 'lost' : null,
    failures: 0,
  })
  const busy = useRef<'waiting' | 'sent' | null>(null)
  const turn = useRef(0)
  const fail = (failure: ShowReason | null) =>
    setState(({ failures }) => ({ phase: 'idle', failure, failures: failures + 1 }))
  useEffect(
    () => () => {
      turn.current += 1
    },
    [],
  )
  return {
    ...state,
    held: held?.screen ?? null,
    /** This, or what was written before it, had no answer once and may have been seen. */
    former: start.former,
    /** The request has left: nothing takes it back. */
    leaving: () => busy.current === 'sent',
    /** null: it was not shown. `file` is waited for; it rejects when it could not be made ready. */
    send: async (
      file: () => Promise<PreparedFile | null>,
      input: (file: PreparedFile | null) => Omit<ShowInput, 'requestId'>,
      screen: Screen,
    ): Promise<{ show: LiveShow | null } | null> => {
      if (busy.current) return null
      const mine = ++turn.current
      let sent = held
      if (!sent) {
        busy.current = 'waiting'
        setState((before) => ({ ...before, phase: 'waiting', failure: null }))
        try {
          const ready = await file()
          if (turn.current !== mine) return null
          sent = make(input(ready), screen)
        } catch {
          // The preview of the file says why.
          if (turn.current === mine) {
            busy.current = null
            fail(null)
          }
          return null
        }
      }
      busy.current = 'sent'
      setState((before) => ({ ...before, phase: 'sent', failure: null }))
      try {
        const show = await post(place, sent, held !== null)
        // This one takes their place: they are no longer what the DM is writing.
        for (const key of start.others) unanswered.delete(key)
        setHeld(null)
        setState({ phase: 'idle', failure: null, failures: 0 })
        return { show }
      } catch (error) {
        const { reason } = error as ShowError
        setHeld(reason === 'lost' ? sent : null)
        fail(reason)
        return null
      } finally {
        busy.current = null
      }
    },
    /** Pressed and still waiting for the file: nothing has left, and nothing will. */
    cancel: () => {
      if (busy.current !== 'waiting') return false
      turn.current += 1
      busy.current = null
      setState((before) => ({ ...before, phase: 'idle' }))
      return true
    },
    /** Something was changed since: the last failure no longer applies. What has no answer stays. */
    edited: () => {
      if (!busy.current && !held && state.failure)
        setState((before) => ({ ...before, failure: null }))
    },
  }
}

/** For the events of the map: a story card, to everybody and without a sheet. Rejects with ShowError. */
export function useShowCardToAll(campaignId: string) {
  const { heldAt, lostAt, post, make } = useSender(campaignId)
  const running = useRef(new Map<string, Promise<void>>())
  return (card: ShowCard, retry = false) => {
    const place = `event:${JSON.stringify([card.title, card.body, card.image_path])}`
    const now = running.current.get(place)
    if (now) return now
    const run = async () => {
      if (retry) {
        // Never as another one: it may have been shown, and be over by now.
        const lost = lostAt(place)
        if (lost?.fate === 'arrived') return
        if (lost) return void (await post(place, lost.sent, true))
      }
      const held = heldAt(place)
      if (held && held !== 'arrived') return void (await post(place, held, true))
      const picture = cardPicture(card)
      const file = picture
        ? await files()
            .then(({ copyPicture }) => copyPicture(campaignId, picture))
            .catch((error: unknown) => {
              const reason = error instanceof PrepareError ? error.reason : 'unavailable'
              throw new ShowError(reason === 'photo' ? 'unavailable' : reason)
            })
        : null
      const what = newShow(cardContent(card), card.title, file)
      await post(place, make({ what, people: null, keep: true }, null), false)
    }
    const sending = run().finally(() => running.current.delete(place))
    running.current.set(place, sending)
    return sending
  }
}

const useEnding = (
  campaignId: string,
  end: (repo: ShowingRepository, showId: string) => Promise<void>,
  /** Not only over: nothing is left of it. */
  gone = false,
) => {
  const { userId, cache, same, send } = useWrites()
  return useMutation<void, ShowError, string>({
    ...once,
    mutationFn: (showId) => send((repo) => end(repo, showId)),
    // Said at once, also when the reading that follows does not come.
    onSuccess: (_done, showId) => {
      if (!same()) return
      const without = <Row extends { id: string }>(rows: Row[]) =>
        rows.filter(({ id }) => id !== showId)
      cache.setQueryData<DmShows>(
        partKey(userId, campaignId, 'dm'),
        (now) => now && { ...now, live: without(now.live) },
      )
      if (gone)
        cache.setQueryData<InfiniteData<ShownPage>>(
          partKey(userId, campaignId, 'wall'),
          (wall) =>
            wall && {
              ...wall,
              pages: wall.pages.map((page) => ({ ...page, items: without(page.items) })),
            },
        )
    },
    // Nobody waits for the reading: it may be the one that does not come.
    onSettled: () => {
      if (same()) void cache.invalidateQueries({ queryKey: campaignShowsKey(userId, campaignId) })
    },
  })
}
/** The DM: closes it on every phone. */
export const useStopShowing = (campaignId: string) =>
  useEnding(campaignId, (repo, showId) => repo.stop(campaignId, showId))
/** The DM: takes it away, also from whoever kept it. */
export const useRemoveShown = (campaignId: string) =>
  useEnding(campaignId, (repo, showId) => repo.remove(campaignId, showId), true)

/** After an undo: the former goes when the new one has taken its place for all who keep it. It is a tidy
 * "Mostrado" and nothing else, so what fails is not told. */
export function useTidyFormer(campaignId: string) {
  const { send } = useWrites()
  const { mutateAsync } = useRemoveShown(campaignId)
  return async (formerId: string, newId: string) => {
    try {
      const { items } = await send((repo) => repo.shown(campaignId, null))
      const former = items.find(({ id }) => id === formerId)
      const again = items.find(({ id }) => id === newId)
      if (former && again && takesItsPlace(former, again)) await mutateAsync(formerId)
    } catch {
      // It stays twice in the list.
    }
  }
}

/** The Player has it on screen, or has closed it. */
const markKey = ['show-mark']
/** Whether something of this app is being saved; what a reader has opened or closed is not. */
export const useSaving = () =>
  useIsMutating({ predicate: ({ options }) => options.mutationKey !== markKey }) > 0
export function useMarkShow() {
  const { userId, cache, same, send } = useWrites()
  const queryKey = myShowsKey(userId)
  return useMutation<void, ShowError, { showId: string; closed: boolean }>({
    mutationKey: markKey,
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
function jobFor(campaignId: string, what: What) {
  if (what === null) return null
  if (!(what instanceof File))
    return createPreparing(async () => (await files()).copyPicture(campaignId, what))
  // One sender for every try: the photo is encoded once.
  let sender: ReturnType<Awaited<ReturnType<typeof files>>['photoSender']> | null = null
  return createPreparing(async (onProgress, signal) => {
    sender ??= (await files()).photoSender(campaignId, what)
    return sender(onProgress, signal)
  })
}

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
