import {
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { newRequestId } from '@/shared/lib/request-id'
import { economyScope } from './api'
import {
  listGoldMovements,
  listRewardPromises,
  moveGold,
  saveRewardPromise,
  setRewardPromiseStatus,
  undoGold,
  type GoldPayload,
  type PromiseInput,
} from './data/gold-repository'
import type { GoldResult, RewardPromise } from './domain/gold'

// RYT-211: queries and mutations of the gold journal and the promises. Every key sits under the
// economy scope of the signed-in user, so a sign-out or another identity drops them with the rest.

const goldScope = (userId: string, campaignId: string) =>
  [...economyScope(userId, campaignId), 'gold'] as const

function useGuard() {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  return {
    userId,
    check: () => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
    },
    same: () => !!userId && controller?.getSnapshot().user?.id === userId,
  }
}

/** Gold moved: every purse, the snapshot, the journal and the promises are read again. */
const refresh = (cache: QueryClient, userId: string, campaignId: string) =>
  cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })

/** Gives or charges one batch. The request id belongs to the draft: a retry repeats it. */
export function useMoveGold(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: {
      direction: 'give' | 'charge'
      payload: GoldPayload
      requestId: string
    }) => {
      check()
      return moveGold(campaignId, input.direction, input.payload, input.requestId)
    },
    onSuccess: async () => {
      if (same()) await refresh(cache, userId!, campaignId)
    },
  })
}

/** What an undo needs without a React owner: the notification outlives the sheet that made the batch. */
export function useUndoGold(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return async (group: string): Promise<GoldResult> => {
    check()
    const result = await undoGold(campaignId, group, newRequestId())
    if (same()) await refresh(cache, userId!, campaignId)
    return result
  }
}

export const movementsKey = (userId: string, campaignId: string, character: string | null) =>
  [...goldScope(userId, campaignId), 'movements', character ?? 'all'] as const

/** The journal newest first, one page at a time; a page never splits a batch. */
export function useGoldMovements(campaignId: string, character: string | null, enabled = true) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  return useInfiniteQuery({
    queryKey: movementsKey(userId, campaignId, character),
    queryFn: ({ pageParam, signal }) =>
      listGoldMovements(campaignId, { character, before: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before,
    enabled: enabled && userId !== '',
    staleTime: 15_000,
    retry: 1,
  })
}

export const promisesQuery = (userId: string, campaignId: string, questId: string | null) =>
  queryOptions({
    queryKey: [...goldScope(userId, campaignId), 'promises', questId ?? 'all'] as const,
    queryFn: ({ signal }) => listRewardPromises(campaignId, questId, signal),
    staleTime: 15_000,
    retry: 1,
  })

export function usePromises(campaignId: string, questId: string | null, enabled = true) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  return useQuery({
    ...promisesQuery(userId, campaignId, questId),
    enabled: enabled && userId !== '',
  })
}

/** Creates (revision 0) or edits a promise; the id is the client's, so a retry cannot duplicate it. */
export function useSavePromise(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: {
      id: string
      revision: number
      input: PromiseInput
      requestId: string
    }) => {
      check()
      return saveRewardPromise(campaignId, input.id, input.revision, input.input, input.requestId)
    },
    onSettled: async () => {
      if (same()) await cache.invalidateQueries({ queryKey: economyScope(userId!, campaignId) })
    },
  })
}

export function useSetPromiseStatus(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { promise: RewardPromise; status: 'open' | 'paid' | 'void' }) => {
      check()
      return setRewardPromiseStatus(
        campaignId,
        input.promise.id,
        input.promise.revision,
        input.status,
        newRequestId(),
      )
    },
    onSettled: async () => {
      if (same()) await cache.invalidateQueries({ queryKey: economyScope(userId!, campaignId) })
    },
  })
}
