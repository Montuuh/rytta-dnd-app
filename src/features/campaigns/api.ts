import { notifyManager, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { config } from '@/shared/lib/config'
import { slowPollMs } from '@/shared/lib/live-poll'
import { loadPart } from '@/shared/lib/failed-parts'
import type {
  Campaign,
  CampaignCover,
  CampaignRepository,
  ChosenContent,
  CreateCampaignInput,
} from './domain/campaign'
import type { CoverChange } from './domain/campaign-cover'
import { syncCampaignShells } from './domain/campaign-shell'
import { CampaignStartError, chosenKey, type StartChange } from './domain/campaign-start'
import { setCampaignCover, setDiceSettings, setPartyLevel } from './data/settings-repository'
import { CampaignSettingsError, type DiceSettings } from './domain/settings'

async function repository(): Promise<CampaignRepository> {
  if (config.VITE_DATA_MODE === 'demo')
    return (await import('./data/demo-repository')).demoCampaignRepository
  const [{ getSupabase }, { createSupabaseCampaignRepository }] = await loadPart(() =>
    Promise.all([import('@/shared/api/supabase'), import('./data/supabase-repository')]),
  )
  return createSupabaseCampaignRepository(
    getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!),
  )
}

/**
 * Campaigns, invitations and members have no realtime channel. A visible tab re-reads them every
 * minute, on focus and on reconnect, and the user's own mutations invalidate them at once, so a
 * removed member or a module switch reaches the other tabs within a minute.
 */
const campaignPoll = {
  refetchInterval: slowPollMs,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
} as const

export const campaignsQuery = (userId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaigns'],
    queryFn: async ({ signal }) => {
      const list = await (await repository()).list(signal)
      // RYT-160: the shells kept for offline follow the list (renamed, left, removed).
      if (config.VITE_DATA_MODE === 'supabase') syncCampaignShells(userId, list)
      return list
    },
    ...campaignPoll,
  })
export const invitationsQuery = (userId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'invitations'],
    queryFn: async ({ signal }) => (await repository()).invitations(signal),
    ...campaignPoll,
  })
export const membersQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'members'],
    queryFn: async ({ signal }) => (await repository()).members(campaignId, signal),
    ...campaignPoll,
  })
export const sentInvitationsQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'sent-invitations'],
    queryFn: async ({ signal }) => (await repository()).sentInvitations(campaignId, signal),
    ...campaignPoll,
  })
export const auditEventsQuery = (userId: string, campaignId: string, characterId?: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'audit-events', characterId ?? 'all'],
    queryFn: async ({ signal }) =>
      (await repository()).auditEvents(campaignId, signal, characterId),
    ...campaignPoll,
  })
/**
 * RYT-246: the start record of a new campaign (null for older ones), read by its DM. It follows the
 * members, invitations and encounters through the slow poll and the invalidations below.
 */
export const campaignStartQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'start'],
    queryFn: async ({ signal }) => (await repository()).start(campaignId, signal),
    ...campaignPoll,
  })
/**
 * RYT-255: the DM landing's one aggregate read (shop orders, counts, prep facts). Polled every 30 s
 * while the tab is visible; the landing's own mutations invalidate it. Rest, join requests, the
 * live session and combat keep their realtime-backed queries under their own keys.
 */
export const dmHomeQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'dm-home'],
    queryFn: async ({ signal }) =>
      (await loadPart(() => import('./data/dm-home-repository'))).getDmHome(campaignId, signal),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })
/** RYT-246: how many items the basic set brings for a content choice; no polling, it only changes with the choice. */
export const basicItemsCountQuery = (userId: string, chosen: readonly ChosenContent[]) =>
  queryOptions({
    queryKey: ['private', userId, 'basic-items', chosenKey(chosen)],
    queryFn: async ({ signal }) => (await repository()).countBasicItems([...chosen], signal),
    staleTime: 5 * 60_000,
  })

export type CampaignAction =
  | ({ kind: 'create' } & CreateCampaignInput)
  | { kind: 'invite'; campaignId: string; email: string }
  | { kind: 'respond'; invitationId: string; accept: boolean }
  | { kind: 'revoke'; invitationId: string }
  | { kind: 'member'; campaignId: string; userId: string; role: 'dm' | 'player' | null }
  | { kind: 'modules'; campaignId: string; modules: string[] }

export function useCampaignAction() {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const client = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (action: CampaignAction) => {
      if (!navigator.onLine) throw new Error('Offline')
      if (!userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('Sign in required')
      const repo = await repository()
      if (controller?.getSnapshot().user?.id !== userId) throw new Error('Identity changed')
      switch (action.kind) {
        case 'create':
          return repo.create({
            name: action.name,
            description: action.description,
            chosen: action.chosen,
            modules: action.modules,
            cover: action.cover,
            basicItems: action.basicItems,
            language: action.language,
            requestId: action.requestId,
          })
        case 'invite':
          return repo.invite(action.campaignId, action.email)
        case 'respond':
          return repo.respond(action.invitationId, action.accept)
        case 'revoke':
          return repo.revoke(action.invitationId)
        case 'member':
          return repo.changeMember(action.campaignId, action.userId, action.role)
        case 'modules':
          return repo.setModules(action.campaignId, action.modules)
      }
    },
    onSuccess: async (_result, action) => {
      if (controller?.getSnapshot().user?.id !== userId) return
      await client.cancelQueries({ queryKey: ['private', userId] })
      // Module toggles never change who may read the campaign, so cached rows can stay
      // mounted (keeping keyboard focus on the toggled switch) while they refetch. Membership
      // and role changes still drop private campaign data before refetching.
      if (action.kind !== 'modules')
        client.removeQueries({
          predicate: (q) =>
            q.queryKey[0] === 'private' && q.queryKey[1] === userId && q.queryKey[2] === 'campaign',
        })
      await client.invalidateQueries({ queryKey: ['private', userId] })
    },
  })
}

/**
 * RYT-130: the DM sets (or clears) the party level. Each intent carries one request id; pressing
 * the retry with the same id never applies twice. Campaigns, characters and the audit trail
 * reload, so the Players' prompt and the DM's count follow.
 */
export function useSetPartyLevel(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const client = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { level: number | null; requestId: string }) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new CampaignSettingsError('unavailable')
      return setPartyLevel(campaignId, input.level, input.requestId)
    },
    onSuccess: async () => {
      if (controller?.getSnapshot().user?.id !== userId) return
      await client.invalidateQueries({ queryKey: ['private', userId] })
    },
  })
}

/**
 * RYT-262: the DM sets the campaign's cover (null: the one derived from it). A plain function, not a
 * mutation, because the undo notice calls it after the sheet that made the change has gone. The
 * campaign lists take the answer once it is stored: a poll already on its way is dropped, as it may
 * bring the cover from before, and the list is read again. It resolves when the screens have
 * the new cover, so whoever showed it while it was being saved can let go without a flash.
 */
export function useChangeCampaignCover(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const client = useQueryClient()
  return async (cover: CampaignCover | null, requestId: string): Promise<CoverChange> => {
    const same = () => Boolean(userId) && controller?.getSnapshot().user?.id === userId
    if (!navigator.onLine || !same()) throw new CampaignSettingsError('unavailable')
    const change = await setCampaignCover(campaignId, cover, requestId)
    if (!same()) return change
    const queryKey = ['private', userId, 'campaigns']
    await client.cancelQueries({ queryKey })
    client.setQueriesData<Campaign[]>({ queryKey }, (list) =>
      list?.map((campaign) =>
        campaign.id === campaignId ? { ...campaign, cover: change.cover } : campaign,
      ),
    )
    void client.invalidateQueries({ queryKey })
    await new Promise<void>((resolve) => notifyManager.schedule(resolve))
    return change
  }
}

/**
 * RYT-133: the DM sets how the table rolls and who reads the rolls. Each intent carries one
 * request id, as the party level does; the campaign list reloads so every screen follows.
 */
export function useSetDiceSettings(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const client = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { settings: DiceSettings; requestId: string }) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new CampaignSettingsError('unavailable')
      return setDiceSettings(campaignId, input.settings, input.requestId)
    },
    onSuccess: async () => {
      if (controller?.getSnapshot().user?.id !== userId) return
      await client.invalidateQueries({ queryKey: ['private', userId] })
    },
  })
}

/**
 * RYT-246: the DM closes the storeroom notice or hides "Prepara tu mesa". Both are stored per
 * campaign and idempotent; the answer is the new start record, so the screen follows at once.
 */
export function useCampaignStartChange(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const client = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (change: StartChange) => {
      if (!navigator.onLine) throw new CampaignStartError('unavailable')
      if (!userId || controller?.getSnapshot().user?.id !== userId)
        throw new CampaignStartError('unavailable')
      return (await repository()).updateStart(campaignId, change)
    },
    onSuccess: async (start) => {
      if (!userId || controller?.getSnapshot().user?.id !== userId) return
      const { queryKey } = campaignStartQuery(userId, campaignId)
      client.setQueryData(queryKey, start)
      // RYT-255: an older campaign's Ocultar lives in get_dm_home's prep facts.
      await Promise.all([
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: dmHomeQuery(userId, campaignId).queryKey }),
      ])
    },
  })
}

/**
 * RYT-246: Deshacer takes the basic set out of the storeroom (archives exactly those items). One
 * intent carries one request id, so pressing it again never archives twice. An open order refuses
 * it ('open-orders'). The storeroom and the start record reload.
 */
export function useUndoStarterItems(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const client = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { requestId: string }) => {
      if (!navigator.onLine) throw new CampaignStartError('unavailable')
      if (!userId || controller?.getSnapshot().user?.id !== userId)
        throw new CampaignStartError('unavailable')
      return (await repository()).undoStarterItems(campaignId, input.requestId)
    },
    onSuccess: async () => {
      if (controller?.getSnapshot().user?.id !== userId) return
      await client.invalidateQueries({ queryKey: ['private', userId] })
    },
  })
}
