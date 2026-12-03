import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { endMarketEvent, startMarketEvent, type StartPayload } from './data/market-repository'

// RYT-212: mutations of the living market. Prices move in the shops, the storeroom and the
// Treasury at once, so a write reads the whole campaign scope again; a stale screen does too.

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

/** Starts an event. The event id and request id belong to the draft: a retry repeats both. */
export function useStartMarketEvent(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { eventId: string; payload: StartPayload; requestId: string }) => {
      check()
      return startMarketEvent(campaignId, input.eventId, input.payload, input.requestId)
    },
    onSettled: async (_data, error) => {
      if (!same()) return
      if (!error || error.message === 'stale' || error.message === 'quota')
        await cache.invalidateQueries({ queryKey: ['private', userId!, 'campaign', campaignId] })
    },
  })
}

/** Ends an event at the revision the DM saw. */
export function useEndMarketEvent(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { eventId: string; revision: number; requestId: string }) => {
      check()
      return endMarketEvent(campaignId, input.eventId, input.revision, input.requestId)
    },
    onSettled: async (_data, error) => {
      if (!same()) return
      if (!error || error.message === 'stale' || error.message === 'ended')
        await cache.invalidateQueries({ queryKey: ['private', userId!, 'campaign', campaignId] })
    },
  })
}
