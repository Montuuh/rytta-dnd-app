import { useCallback, useEffect, useRef } from 'react'
import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { liveChannelUp, livePollInterval } from '@/shared/lib/live-poll'
import { newRequestId } from '@/shared/lib/request-id'
import {
  changeStash,
  loadStash,
  loadStashMoves,
  stashChannelKey,
  subscribeStash,
  type MovesOf,
  type StashAction,
} from './data/repository'
import {
  reasonOf,
  StashError,
  type Stash,
  type StashAnswer,
  type StashReason,
} from './domain/stash'

export const stashScope = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'stash'] as const

/** RYT-265: the stash of a campaign. Read only while something of it is on screen. */
export const stashQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: [...stashScope(userId, campaignId), 'state'],
    queryFn: ({ signal }) => loadStash(campaignId, signal),
    refetchInterval: () => livePollInterval(liveChannelUp(stashChannelKey(campaignId)), 10_000),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    staleTime: 0,
    retry: 1,
  })

/** The stash, followed live: another person's hand shows at once. */
export function useStash(campaignId: string) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const cache = useQueryClient()
  const query = useQuery({ ...stashQuery(userId, campaignId), enabled: userId !== '' })
  useEffect(() => {
    if (!userId) return
    return subscribeStash(campaignId, () => {
      void cache.invalidateQueries({ queryKey: stashScope(userId, campaignId) })
    })
  }, [cache, campaignId, userId])
  return query
}

const morePage = 40
/** Every movement, from the newest: asked for with "Ver más". */
export function useStashMoves(campaignId: string, of: MovesOf, enabled: boolean) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  return useInfiniteQuery({
    ...infiniteQueryOptions({
      queryKey: [...stashScope(userId, campaignId), 'moves', of],
      queryFn: ({ pageParam, signal }) =>
        loadStashMoves(campaignId, of, pageParam, morePage, signal),
      initialPageParam: null as string | null,
      getNextPageParam: (last) => last.next_before,
      retry: 1,
    }),
    enabled: enabled && userId !== '',
  })
}

/**
 * One writer per place on screen. A second press while one is on its way does nothing. After an
 * answer that never came `retry` sends the same request again, which the server does only once;
 * a new intent would take or pay twice.
 */
export function useStashAction(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  const sending = useRef(false)
  const last = useRef<{ key: string; id: string; action: StashAction; done?: Done } | null>(null)
  const {
    mutate,
    reset: clear,
    isPending,
    error,
    variables,
  } = useMutation<StashAnswer, Error, { action: StashAction; id: string }>({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({ action, id }) => {
      if (!navigator.onLine) throw new StashError('offline')
      if (!userId || controller?.getSnapshot().user?.id !== userId)
        throw new StashError('unavailable')
      return changeStash(campaignId, action, id)
    },
    onSuccess: async (answer) => {
      if (!userId || controller?.getSnapshot().user?.id !== userId) return
      const { queryKey } = stashQuery(userId, campaignId)
      // A read that left before this write would bring the stash as it was.
      await cache.cancelQueries({ queryKey, exact: true })
      cache.setQueryData<Stash>(queryKey, answer.stash)
      const scope = ['private', userId, 'campaign', campaignId]
      void cache.invalidateQueries({ queryKey: [...stashScope(userId, campaignId), 'moves'] })
      void cache.invalidateQueries({ queryKey: [...scope, 'inventory'] })
      void cache.invalidateQueries({ queryKey: [...scope, 'characters'] })
    },
    onError: (failure) => {
      const reason = reasonOf(failure)
      if (userId && reason !== 'offline' && reason !== 'lost')
        void cache.invalidateQueries({ queryKey: stashScope(userId, campaignId) })
    },
    onSettled: () => {
      sending.current = false
    },
  })
  const post = useCallback(() => {
    const request = last.current
    if (!request || sending.current) return
    sending.current = true
    mutate(
      { action: request.action, id: request.id },
      {
        onSuccess: (answer) => {
          last.current = null
          request.done?.(answer)
        },
      },
    )
  }, [mutate])
  const send = useCallback(
    (action: StashAction, done?: Done) => {
      if (sending.current) return
      const key = JSON.stringify(action)
      const id = last.current?.key === key ? last.current.id : newRequestId()
      last.current = { key, id, action, done }
      post()
    },
    [post],
  )
  /** Another thing, another intent: what had no answer is left as the stash now shows it. */
  const reset = useCallback(() => {
    if (sending.current) return
    last.current = null
    clear()
  }, [clear])
  return {
    send,
    /** Sends again what had no answer. */
    retry: post,
    reset,
    pending: isPending,
    action: isPending ? (variables?.action ?? null) : null,
    lastKind: variables?.action.kind ?? null,
    reason: error ? reasonOf(error) : (null as StashReason | null),
  }
}
type Done = (answer: StashAnswer) => void
export type StashWriter = ReturnType<typeof useStashAction>
