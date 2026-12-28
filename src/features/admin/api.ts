import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { config } from '@/shared/lib/config'
import type { AiLimits } from './domain/ai'
import {
  checkAiConnection,
  countFailures,
  enterCampaign,
  exitCampaign,
  findAccount,
  loadAiLog,
  loadAiMonth,
  loadAudit,
  loadCampaigns,
  loadFailure,
  loadFailures,
  loadFavourites,
  loadStatus,
  loadSummary,
  loadUsage,
  resolveFailure,
  setAiAccess,
  setAiCredit,
  setAiLimits,
  setFavourite,
} from './data/repository'

const root = (userId: string) => ['private', userId, 'admin'] as const

export const adminStatusQuery = (userId: string) =>
  queryOptions({
    queryKey: [...root(userId), 'status'],
    queryFn: ({ signal }) => loadStatus(signal),
    staleTime: 60_000,
  })

/** The caller's admin status; nothing for demo builds or signed-out visitors. */
export function useAdminStatus() {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  return useQuery({
    ...adminStatusQuery(userId),
    enabled: config.VITE_DATA_MODE === 'supabase' && !!state.user,
  })
}

export const adminCampaignsQuery = (userId: string, search: string) =>
  queryOptions({
    queryKey: [...root(userId), 'campaigns', search],
    queryFn: ({ signal }) => loadCampaigns(search, signal),
    placeholderData: (previous) => previous,
  })
export const adminSummaryQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: [...root(userId), 'summary', campaignId],
    queryFn: ({ signal }) => loadSummary(campaignId, signal),
  })
export const adminFavouritesQuery = (userId: string) =>
  queryOptions({
    queryKey: [...root(userId), 'favourites'],
    queryFn: ({ signal }) => loadFavourites(signal),
  })
export const adminAuditQuery = (userId: string) =>
  queryOptions({
    queryKey: [...root(userId), 'audit'],
    queryFn: ({ signal }) => loadAudit(signal),
  })
export const adminUsageQuery = (userId: string) =>
  queryOptions({
    queryKey: [...root(userId), 'usage'],
    queryFn: ({ signal }) => loadUsage(signal),
  })

/** Entering or leaving a campaign changes what the whole app may read: refresh everything private. */
export function useAdminAccess() {
  const client = useQueryClient()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const refresh = () => client.invalidateQueries({ queryKey: ['private', userId] })
  const enter = useMutation({ mutationFn: enterCampaign, onSettled: refresh })
  const exit = useMutation({ mutationFn: exitCampaign, onSettled: refresh })
  return { enter, exit }
}

export function useAdminFavourite() {
  const client = useQueryClient()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  return useMutation({
    mutationFn: ({ campaignId, favourite }: { campaignId: string; favourite: boolean }) =>
      setFavourite(campaignId, favourite),
    onSettled: () => client.invalidateQueries({ queryKey: root(userId) }),
  })
}

export function useAccountLookup() {
  const client = useQueryClient()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  return useMutation({
    mutationFn: findAccount,
    onSettled: () => client.invalidateQueries({ queryKey: [...root(userId), 'audit'] }),
  })
}

// RYT-196: the IA tab. A null month is the current one.
const aiRoot = (userId: string) => [...root(userId), 'ai'] as const
export const adminAiMonthQuery = (userId: string, month: string | null) =>
  queryOptions({
    queryKey: [...aiRoot(userId), 'month', month ?? 'current'],
    queryFn: ({ signal }) => loadAiMonth(month, signal),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  })
export const adminAiLogQuery = (userId: string, month: string | null) =>
  queryOptions({
    queryKey: [...aiRoot(userId), 'log', month ?? 'current'],
    queryFn: ({ signal }) => loadAiLog(month, signal),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  })

/** Every AI change refreshes the month, the log and the audit list. */
export function useAiChanges() {
  const client = useQueryClient()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: aiRoot(userId) }),
      client.invalidateQueries({ queryKey: [...root(userId), 'audit'] }),
    ])
  return {
    access: useMutation({
      mutationFn: (change: { campaignId: string; assistants: string[]; cap: number | null }) =>
        setAiAccess(change.campaignId, change.assistants, change.cap),
      onSettled: refresh,
    }),
    limits: useMutation({
      mutationFn: (limits: AiLimits) => setAiLimits(limits),
      onSettled: refresh,
    }),
    credit: useMutation({
      mutationFn: (credit: number | null) => setAiCredit(credit),
      onSettled: refresh,
    }),
    check: useMutation({ mutationFn: checkAiConnection, onSettled: refresh }),
  }
}

/** RYT-276: how many failures are open, for the mark on a super admin's own button. */
export function useOpenFailures(admin: boolean) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  return useQuery({
    queryKey: [...root(userId), 'failures', 'count'],
    queryFn: ({ signal }) => countFailures(signal),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    enabled: admin && !!state.user,
  })
}
export const adminFailuresQuery = (userId: string) =>
  queryOptions({
    queryKey: [...root(userId), 'failures', 'list'],
    queryFn: ({ signal }) => loadFailures(signal),
  })
export const adminFailureQuery = (userId: string, id: string) =>
  queryOptions({
    queryKey: [...root(userId), 'failures', 'one', id],
    queryFn: ({ signal }) => loadFailure(id, signal),
  })
export function useResolveFailure() {
  const client = useQueryClient()
  const { state } = useAuth()
  return useMutation({
    mutationFn: ({ id, resolved }: { id: string; resolved: boolean }) =>
      resolveFailure(id, resolved),
    onSettled: () =>
      client.invalidateQueries({ queryKey: [...root(state.user?.id ?? ''), 'failures'] }),
  })
}
