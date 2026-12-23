import { useEffect, useState } from 'react'
import {
  queryOptions,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import {
  answerNextSession,
  finishGame,
  getNextSession,
  removeNextSession,
  setNextSession,
  type RemoveInput,
  type SetInput,
} from './data/repository'
import { NextSessionError, type NextSession } from './domain/next-session'
import { withAnswer, type AnswerInput } from './domain/people'
import { serverClock } from './domain/when'

/** Under the campaign's scope: what refreshes the campaign refreshes the date too. */
export const nextSessionKey = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'next-session'] as const

/** RYT-263: no signal carries it (ADR 078), so whoever has it on screen asks every half minute. */
export const nextSessionQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: nextSessionKey(userId, campaignId),
    queryFn: ({ signal }) => getNextSession(campaignId, signal),
    staleTime: 0,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  })

/** This device's zone. Some browsers do not know theirs and say so in ways no server takes. */
export function deviceZone() {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone as string | undefined
  return zone && zone !== 'Etc/Unknown' ? zone : 'UTC'
}

/** This device's moment, by the minute and on return to the tab. */
function useMinute() {
  const [at, setAt] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setAt(Date.now())
    const timer = setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return at
}

const answerKey = (userId: string, campaignId: string) =>
  [...nextSessionKey(userId, campaignId), 'answer'] as const

/**
 * The next session and the server's moment. An answer on its way already counts in `data`: it is
 * laid over what was read, so no read that lands meanwhile takes it off, and a failure leaves
 * what the server has.
 */
export function useNextSession(campaignId: string): UseQueryResult<NextSession> & { now: number } {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const query = useQuery({ ...nextSessionQuery(userId, campaignId), enabled: userId !== '' })
  const minute = useMinute()
  const sending = useMutationState({
    filters: { mutationKey: answerKey(userId, campaignId), status: 'pending' },
    select: (mutation) => mutation.state.variables as AnswerInput,
  }).at(-1)
  const read = query.data
  return {
    ...query,
    data: read && sending ? withAnswer(read, sending) : read,
    now: read ? serverClock(read.now, query.dataUpdatedAt, minute) : minute,
  } as UseQueryResult<NextSession> & { now: number }
}

/** The writes of one table run one after another; the request id is the caller's, one per intent. */
function useNextWrite<Input>(
  campaignId: string,
  kind: 'set' | 'remove' | 'answer',
  send: (campaignId: string, input: Input) => Promise<NextSession>,
) {
  const { state, controller } = useAuth()
  const userId = state.user?.id ?? ''
  const cache = useQueryClient()
  const queryKey = nextSessionKey(userId, campaignId)
  const same = () => userId !== '' && controller?.getSnapshot().user?.id === userId
  return useMutation<NextSession, NextSessionError, Input>({
    mutationKey: [...queryKey, kind],
    scope: { id: queryKey.join(':') },
    retry: false,
    networkMode: 'always',
    mutationFn: async (input) => {
      if (!navigator.onLine) throw new NextSessionError('offline')
      if (!same()) throw new NextSessionError('forbidden')
      try {
        return await send(campaignId, input)
      } catch (error) {
        throw error instanceof NextSessionError ? error : new NextSessionError('unavailable')
      }
    },
    onSuccess: async (next) => {
      if (!same()) return
      // A read that left before the write would bring back what there was.
      await cache.cancelQueries({ queryKey })
      cache.setQueryData<NextSession>(queryKey, next)
    },
    onError: ({ reason }) => {
      if (!same() || reason === 'offline') return
      const reading = cache.invalidateQueries({ queryKey })
      // The refusal is said once the date it speaks of is on screen.
      if (reason === 'stale' || reason === 'closed') return reading
    },
  })
}

/** The DM: sets the date, corrects it or moves it to another day. */
export const useSetNextSession = (campaignId: string) =>
  useNextWrite<SetInput>(campaignId, 'set', setNextSession)

/** The DM finishes tonight's game without closing its session, which would do the same. */
export function useFinishGame(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async () => {
      if (!navigator.onLine) throw new NextSessionError('offline')
      if (!userId || controller?.getSnapshot().user?.id !== userId)
        throw new NextSessionError('forbidden')
      await finishGame(campaignId)
    },
  })
}

/** The DM: takes the date away, and the answers with it. */
export const useRemoveNextSession = (campaignId: string) =>
  useNextWrite<RemoveInput>(campaignId, 'remove', removeNextSession)

/** A Player, for themselves. */
export const useAnswerNextSession = (campaignId: string) =>
  useNextWrite<AnswerInput>(campaignId, 'answer', answerNextSession)
