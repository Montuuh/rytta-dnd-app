import { useCallback, useEffect, useRef, useState } from 'react'
import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { faceCurse, inventoryQuery } from '@/features/inventory'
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
import { failed, isHeld, latest, sent, type Request } from './domain/request'
import { reasonOf, StashError, type Stash, type StashAnswer } from './domain/stash'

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
export function useStashMoves(
  campaignId: string,
  of: MovesOf,
  enabled: boolean,
  /** Of the stash on screen: another one means there are movements these pages do not have. */
  revision: number,
) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const cache = useQueryClient()
  const seen = useRef(revision)
  useEffect(() => {
    if (seen.current === revision) return
    seen.current = revision
    void cache.invalidateQueries({ queryKey: [...stashScope(userId, campaignId), 'moves', of] })
  }, [cache, campaignId, of, revision, userId])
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

/** Writes without an answer, by what they asked for. They outlive the sheet that sent them. */
const doubts = new Map<string, { id: string; at: number }>()
/** Later than this, asking for the same is asking for more. */
const doubtMs = 60_000

type Done = (answer: StashAnswer) => void

/**
 * One writer per place on screen. While its request is `held` (on its way, or without an answer) the
 * place shows what was pressed and changes nothing: `retry` sends that same request, which the server
 * does only once. `reset` lets go of it, for another intent.
 */
export function useStashAction(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  const [request, setRequest] = useState<Request<StashAction> | null>(null)
  // The same, for a second press before the screen is drawn again.
  const current = useRef<{ request: Request<StashAction> | null; done?: Done }>({ request: null })
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const put = useCallback((next: Request<StashAction> | null) => {
    current.current.request = next
    setRequest(next)
  }, [])
  const { mutateAsync } = useMutation<StashAnswer, Error, { action: StashAction; id: string }>({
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
      cache.setQueryData<Stash>(queryKey, (known) => latest(known, answer.stash))
    },
    onSettled: (_answer, failure) => {
      if (!userId || controller?.getSnapshot().user?.id !== userId) return
      // What was not sent changed nothing. Anything else may have moved things, purses and prices, and
      // the read cancelled above may have been bringing somebody else's change.
      if (failure && !(failure instanceof StashError && failure.left)) return
      void cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
  const doubtOf = useCallback(
    (action: StashAction) => `${userId}:${campaignId}:${JSON.stringify(action)}`,
    [userId, campaignId],
  )
  /** The id of the same write when it was lost and nothing has been read since: it is that one. */
  const idFor = useCallback(
    (action: StashAction) => {
      const doubt = doubts.get(doubtOf(action))
      if (!doubt || !userId || Date.now() - doubt.at > doubtMs) return null
      const read =
        action.kind === 'leave' || action.kind === 'passAll'
          ? inventoryQuery(userId, campaignId, action.characterId).queryKey
          : stashQuery(userId, campaignId).queryKey
      return (cache.getQueryState(read)?.dataUpdatedAt ?? 0) > doubt.at ? null : doubt.id
    },
    [cache, campaignId, doubtOf, userId],
  )
  const post = useCallback(
    async (next: Request<StashAction>) => {
      put(next)
      const key = doubtOf(next.action)
      try {
        const answer = await mutateAsync({ action: next.action, id: next.id })
        doubts.delete(key)
        const { done } = current.current
        put(null)
        if (mounted.current) done?.(answer)
      } catch (failure) {
        const left = failure instanceof StashError && failure.left
        // RYT-293: a curse that refuses something is told with the refusal.
        if (reasonOf(failure) === 'cursed' && next.action.kind === 'leave')
          for (const line of next.action.lines)
            await faceCurse(campaignId, line.item_id).catch(() => undefined)
        const after = failed(next, reasonOf(failure), left)
        if (after.state === 'refused') doubts.delete(key)
        else if (left) doubts.set(key, { id: next.id, at: Date.now() })
        put(after)
      }
    },
    [campaignId, doubtOf, mutateAsync, put],
  )
  const send = useCallback(
    (action: StashAction, done?: Done) => {
      if (current.current.request?.state === 'sent') return
      current.current.done = done
      const again = idFor(action)
      void post(sent(action, again ?? newRequestId(), again !== null))
    },
    [idFor, post],
  )
  const retry = useCallback(() => {
    const { request: last } = current.current
    if (last?.state === 'lost') void post(sent(last.action, last.id, true))
  }, [post])
  const reset = useCallback(() => {
    if (current.current.request?.state !== 'sent') put(null)
  }, [put])
  return {
    send,
    /** Sends again what had no answer. */
    retry,
    /** Another thing, another intent. Nothing happens while a request is on its way. */
    reset,
    pending: request?.state === 'sent',
    held: isHeld(request),
    /** What was asked, while it is on its way or after it failed. */
    asked: request?.action ?? null,
    reason: request?.reason ?? null,
  }
}
export type StashWriter = ReturnType<typeof useStashAction>
