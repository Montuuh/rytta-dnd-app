import { useEffect } from 'react'
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import {
  approve,
  authDetails,
  campaignAiSettings,
  campaignChoices,
  cutCampaignConnection,
  decide,
  deny,
  myConnections,
  myPending,
  pendingPictureUrl,
  readAuthorization,
  revokeConnection,
  safeRedirect,
  serverAddress,
  setCampaignAiAccess,
  subscribePending,
  updateConnection,
  usage,
} from './data/repository'
import type { Authorization } from './domain/connection'
import type { Pending } from './domain/pending'

const scope = (userId: string) => ['private', userId, 'ai-connections'] as const
const pendingScope = (userId: string) => [...scope(userId), 'pending'] as const

/**
 * The consent page's data. Auth answers with a redirect when this app already holds the member's
 * consent; otherwise Rytta's own reading of the authorization (real client, origin, campaigns).
 */
export const authorizationQuery = (userId: string, id: string) =>
  queryOptions({
    queryKey: [...scope(userId), 'authorization', id],
    queryFn: async (): Promise<{ redirect: string } | { authorization: Authorization }> => {
      const details = await authDetails(id)
      if ('redirect_url' in details) return { redirect: safeRedirect(details.redirect_url) }
      return { authorization: await readAuthorization(id) }
    },
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })

export const connectionsQuery = (userId: string) =>
  queryOptions({
    queryKey: [...scope(userId), 'connections'],
    queryFn: ({ signal }) => myConnections(signal),
    staleTime: 30_000,
  })

export const campaignChoicesQuery = (userId: string) =>
  queryOptions({
    queryKey: [...scope(userId), 'choices'],
    queryFn: ({ signal }) => campaignChoices(signal),
    staleTime: 30_000,
  })

export const campaignAiSettingsQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: [...scope(userId), 'campaign', campaignId],
    queryFn: ({ signal }) => campaignAiSettings(campaignId, signal),
    staleTime: 0,
  })

export const pendingQuery = (userId: string, campaignId: string | null) =>
  queryOptions({
    queryKey: [...pendingScope(userId), campaignId ?? 'all'],
    queryFn: ({ signal }) => myPending(campaignId, signal),
    staleTime: 0,
    refetchOnWindowFocus: true,
    // Expiry is time-based; a slow poll keeps the count honest without a signal.
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
  })

/** RYT-242: the signed link of a picture in a waiting change's preview. */
export const pendingPictureQuery = (
  userId: string,
  bucket: 'item-images' | 'creature-images',
  path: string,
) =>
  queryOptions({
    queryKey: [...pendingScope(userId), 'picture', bucket, path],
    queryFn: () => pendingPictureUrl(bucket, path),
    staleTime: 240_000,
    gcTime: 240_000,
    retry: 1,
  })

export const serverAddressQuery = queryOptions({
  queryKey: ['ai-connections', 'server-address'],
  queryFn: serverAddress,
  staleTime: Infinity,
})

export const usageQuery = (userId: string, days: number) =>
  queryOptions({
    queryKey: [...scope(userId), 'usage', days],
    queryFn: ({ signal }) => usage(days, signal),
    staleTime: 60_000,
  })

/** The signed-in member, and a check that the session is still theirs when a write returns. */
function useMember() {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const current = () =>
    navigator.onLine && Boolean(userId) && controller?.getSnapshot().user?.id === userId
  return { userId, current }
}

export function useConsent(authorizationId: string) {
  const { current } = useMember()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (
      choice: { allow: true; campaigns: string[]; toolsets: string[] } | { allow: false },
    ) => {
      if (!current()) throw new Error('unavailable')
      return choice.allow
        ? approve(authorizationId, choice.campaigns, choice.toolsets)
        : deny(authorizationId)
    },
  })
}

export function useConnectionActions() {
  const { userId, current } = useMember()
  const cache = useQueryClient()
  const settle = async () => {
    if (userId && current()) await cache.invalidateQueries({ queryKey: scope(userId) })
  }
  const update = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { id: string; campaigns: string[]; toolsets: string[] }) => {
      if (!current()) throw new Error('unavailable')
      return updateConnection(input.id, input.campaigns, input.toolsets)
    },
    onSettled: settle,
  })
  const revoke = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (id: string) => {
      if (!current()) throw new Error('unavailable')
      await revokeConnection(id)
    },
    onSettled: settle,
  })
  return { update, revoke }
}

export function useCampaignAiActions(campaignId: string) {
  const { userId, current } = useMember()
  const cache = useQueryClient()
  const settle = async () => {
    if (userId && current())
      await cache.invalidateQueries({ queryKey: [...scope(userId), 'campaign', campaignId] })
  }
  const access = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { dms: boolean; players: boolean; revision: number }) => {
      if (!current()) throw new Error('unavailable')
      return setCampaignAiAccess(campaignId, input.dms, input.players, input.revision)
    },
    onSettled: settle,
  })
  const cut = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (connectionId: string) => {
      if (!current()) throw new Error('unavailable')
      await cutCampaignConnection(campaignId, connectionId)
    },
    onSettled: settle,
  })
  return { access, cut }
}

/**
 * Decides one or several of the member's waiting changes, one after another: each decision runs
 * in its own transaction on the server and stands on its own, so a failure stops nothing else.
 */
export function useDecide() {
  const { userId, current } = useMember()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { ids: string[]; approve: boolean }) => {
      const results: { id: string; result?: Pending; error?: string }[] = []
      for (const id of input.ids) {
        if (!current()) throw new Error('unavailable')
        try {
          results.push({ id, result: await decide(id, input.approve) })
        } catch (error) {
          results.push({ id, error: error instanceof Error ? error.message : 'unavailable' })
        }
      }
      return results
    },
    onSettled: async () => {
      if (!userId || !current()) return
      await cache.invalidateQueries({ queryKey: pendingScope(userId) })
      // An approved change moved gold, items, hit points or content: refresh every campaign view.
      await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign'] })
    },
  })
}

/** Keeps the member's pending changes current while Rytta is open (realtime signal). */
export function usePendingRealtime(enabled: boolean) {
  const { state } = useAuth()
  const cache = useQueryClient()
  const userId = state.user?.id
  useEffect(() => {
    if (!enabled || !userId) return
    return subscribePending(userId, () => {
      void cache.invalidateQueries({ queryKey: pendingScope(userId) })
    })
  }, [cache, enabled, userId])
}
