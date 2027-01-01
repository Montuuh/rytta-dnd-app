import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { z } from 'zod'
import { rosterOf } from './domain/roster'
import { useAuth } from '@/features/auth'
import { applyLevelUp, CampaignSettingsError, type LevelUpInput } from '@/features/campaigns'
import {
  changeCharacter,
  changeSheet,
  listPartyEquipment,
  setTraining,
  claimCharacter,
  claimStartingKit,
  getHistory,
  getPartyOverview,
  getPlayLock,
  getSheet,
  historyPageSize,
  listAssignments,
  listCharacters,
  listClaimable,
  listRoster,
  listSheetSummaries,
  previewStartingKit,
  undoStartingKit,
} from './data/repository'
import { isFinalKitError, type KitClaimChoice } from './domain/kit-review'
import type { Character, CharacterAction, Resources } from './domain/character'
import { quietInterval } from '@/shared/lib/live-poll'
import { newRequestId } from '@/shared/lib/request-id'
import { inventoryQuery, startingKitStatusQuery, type TrainingKey } from '@/features/inventory'
import type { SheetAction } from './domain/sheet'
/**
 * Characters in play: each Player's active character plus the DM's unassigned ones (RYT-044).
 * Party, combat, shops and other campaign lists read this, so benched characters stay out.
 */
export const charactersQuery = (userId: string, campaignId: string, filterUserId?: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'characters', filterUserId ?? 'all'],
    queryFn: ({ signal }) => listCharacters(campaignId, signal, filterUserId),
    refetchInterval: quietInterval(campaignId, 20_000),
  })
/** RYT-044: whole rosters (active and in reserve) for the character manager. */
export const characterRosterQuery = (userId: string, campaignId: string, filterUserId?: string) =>
  queryOptions({
    queryKey: [
      'private',
      userId,
      'campaign',
      campaignId,
      'characters',
      'roster',
      filterUserId ?? 'all',
    ],
    queryFn: ({ signal }) => listRoster(campaignId, signal, filterUserId),
    refetchInterval: quietInterval(campaignId, 20_000),
  })

/** RYT-096: the DM's free characters an active Player may claim. 'forbidden' (a DM, a former
 * member) is final, so it is not retried. */
export const claimableCharactersQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'characters', 'claimable'],
    queryFn: ({ signal }) => listClaimable(campaignId, signal),
    refetchInterval: 20_000,
    retry: (count, error) => error.message !== 'forbidden' && count < 1,
  })

/**
 * RYT-096: a Player claims a free character. The refresh is not awaited, so the caller can close
 * its dialog and move focus while the rosters, the party and the portraits reload. A character
 * someone else took ('unavailable') refreshes the free list.
 */
export function useClaimCharacter(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (characterId: string) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('failed')
      return claimCharacter(campaignId, characterId)
    },
    onSuccess: () => {
      if (controller?.getSnapshot().user?.id === userId)
        void cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
    onError: (error) => {
      if (
        error.message === 'unavailable' &&
        userId &&
        controller?.getSnapshot().user?.id === userId
      )
        void cache.invalidateQueries({
          queryKey: claimableCharactersQuery(userId, campaignId).queryKey,
        })
    },
  })
}

/** One Player's roster (the viewer's or the previewed Player's); null owner disables it. */
export function useOwnRoster(campaignId: string, ownerId: string | null) {
  const { state } = useAuth()
  const query = useQuery({
    ...characterRosterQuery(state.user!.id, campaignId, ownerId ?? undefined),
    enabled: Boolean(ownerId),
  })
  return { query, roster: ownerId ? rosterOf(query.data ?? [], ownerId) : null }
}

export function useCharacterAction(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (action: CharacterAction) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
      return changeCharacter(campaignId, action)
    },
    onSuccess: async () => {
      // Character changes stay inside this campaign (sheets, inventory roster, shops).
      if (controller?.getSnapshot().user?.id === userId)
        await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
    onError: async (error) => {
      if (error.message === 'stale' && controller?.getSnapshot().user?.id === userId)
        await cache.invalidateQueries({
          queryKey: ['private', userId, 'campaign', campaignId, 'characters'],
        })
    },
  })
}

/**
 * RYT-044: a Player creates an own character. The refresh is not awaited, so the caller can
 * move on to the sheet wizard before Party re-renders without its onboarding.
 */
export function useCreateOwnCharacter(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({ name, requestId }: { name: string; requestId: string }) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
      return z
        .uuid()
        .parse(await changeCharacter(campaignId, { kind: 'createOwn', name, requestId }))
    },
    onSuccess: () => {
      if (controller?.getSnapshot().user?.id === userId)
        void cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
}

/**
 * RYT-044: archive or restore a character. The refresh is not awaited, so the caller's
 * callbacks run before the character leaves (or rejoins) the list that rendered the control.
 */
export function useArchiveAction(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (action: { kind: 'archive' | 'restore'; characterId: string }) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
      return changeCharacter(campaignId, action)
    },
    onSuccess: () => {
      if (controller?.getSnapshot().user?.id === userId)
        void cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
}

/** RYT-079: the DM marks a character absent or present; the campaign lists refresh. */
export function useAbsentAction(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (action: { characterId: string; absent: boolean }) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
      return changeCharacter(campaignId, { kind: 'absent', ...action })
    },
    onSuccess: () => {
      if (controller?.getSnapshot().user?.id === userId)
        void cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
}

/**
 * RYT-044: switch the active character. Switches run one at a time (mutation scope), so
 * arrowing through the radio group sends them in order and the last choice wins.
 */
export function useActivateCharacter(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    scope: { id: `active-character:${campaignId}` },
    retry: false,
    networkMode: 'always',
    mutationFn: async (characterId: string) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
      return changeCharacter(campaignId, { kind: 'activate', characterId })
    },
    onSettled: async () => {
      if (controller?.getSnapshot().user?.id === userId)
        await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
}

/**
 * Quick resource steps for one character. Each tap updates the cached party at once and is
 * queued per character (mutation scope), so the next tap sends the revision the previous one
 * will produce. Steps for other characters never wait. A conflict refetches the server truth.
 */
export function useResourceAction(campaignId: string, characterId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  const scope = ['private', userId, 'campaign', campaignId, 'characters']
  const mutationKey = ['resources', campaignId, characterId]
  const patch = (resources: Resources) =>
    cache.setQueriesData<unknown>({ queryKey: scope }, (data: unknown) =>
      Array.isArray(data)
        ? data.map((item: Character) =>
            item?.id === characterId && item.character_resources
              ? { ...item, character_resources: resources }
              : item,
          )
        : data,
    )
  const latest = (): Resources | undefined => {
    for (const [, data] of cache.getQueriesData<unknown>({ queryKey: scope }))
      if (Array.isArray(data)) {
        const found = (data as Character[]).find((item) => item?.id === characterId)
        if (found?.character_resources) return found.character_resources
      }
    return undefined
  }
  const mutation = useMutation({
    mutationKey,
    scope: { id: `resources:${characterId}` },
    retry: false,
    networkMode: 'always',
    onMutate: (values: Resources) => {
      // Synchronous so a fast second tap already reads this optimistic revision.
      patch({ ...values, revision: values.revision + 1 })
      void cache.cancelQueries({ queryKey: scope })
    },
    mutationFn: async (values: Resources) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
      await changeCharacter(campaignId, {
        kind: 'resources',
        characterId,
        values,
        requestId: newRequestId(),
      })
    },
    onSettled: () => {
      if (controller?.getSnapshot().user?.id !== userId) return
      // Once the queues of every character end: read before, the others' presses would jump back. Not awaited:
      // a write lasts until this returns, and meanwhile what others change is not read (`FollowChanges`).
      if (cache.isMutating({ mutationKey: ['resources', campaignId] }) <= 1)
        void cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
  return {
    ...mutation,
    /** Applies `change` to the newest known values (optimistic included) and sends it. */
    apply: (change: (current: Resources) => Partial<Resources>) => {
      const current = latest()
      if (!current) return
      mutation.mutate({ ...current, ...change(current) })
    },
  }
}

/** RYT-031 live party state; polls every 10s only while the tab is visible. */
export const partyOverviewQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'characters', 'party-overview'],
    queryFn: ({ signal }) => getPartyOverview(campaignId, signal),
    refetchInterval: quietInterval(campaignId, 10_000),
    refetchIntervalInBackground: false,
  })

export const assignmentsQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'assignments'],
    queryFn: ({ signal }) => listAssignments(campaignId, signal),
    refetchInterval: quietInterval(campaignId, 20_000),
  })

/** RYT-292: what the whole table wears, for the DM. */
export const partyEquipmentQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'characters', 'equipment'],
    queryFn: ({ signal }) => listPartyEquipment(campaignId, signal),
    refetchInterval: quietInterval(campaignId, 20_000),
  })
export const sheetQuery = (userId: string, campaignId: string, characterId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'characters', 'sheet', characterId],
    queryFn: ({ signal }) => getSheet(campaignId, characterId, signal),
    refetchInterval: quietInterval(campaignId, 20_000),
  })
/** RYT-070: refreshed often so the sheet unlocks soon after the DM ends an encounter. */
export const playLockQuery = (userId: string, campaignId: string, characterId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'characters', 'lock', characterId],
    queryFn: ({ signal }) => getPlayLock(campaignId, characterId, signal),
    refetchInterval: quietInterval(campaignId, 10_000),
  })
export const historyQuery = (userId: string, campaignId: string, characterId: string) =>
  infiniteQueryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'characters', 'history', characterId],
    queryFn: ({ signal, pageParam }) => getHistory(campaignId, characterId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) =>
      last.length >= historyPageSize ? (last[last.length - 1]?.at ?? null) : null,
  })
export const sheetSummariesQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'characters', 'sheet-summaries'],
    queryFn: ({ signal }) => listSheetSummaries(campaignId, signal),
    refetchInterval: quietInterval(campaignId, 20_000),
  })
export function useSheetAction(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  const scope = ['private', userId, 'campaign', campaignId, 'characters']
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (action: SheetAction) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
      return changeSheet(campaignId, action)
    },
    onSettled: async (_data, error) => {
      if (controller?.getSnapshot().user?.id !== userId) return
      if (
        !error ||
        error.message === 'stale' ||
        error.message === 'locked' ||
        error.message === 'level-up'
      )
        await cache.invalidateQueries({ queryKey: scope })
    },
  })
}

/** RYT-290: what a character knows how to wear, by hand over their class; null goes back to it. */
export function useTraining(campaignId: string, characterId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({ key, known }: { key: TrainingKey; known: boolean | null }) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
      return setTraining(campaignId, characterId, key, known)
    },
    onSettled: async (_data, error) => {
      if (error || controller?.getSnapshot().user?.id !== userId) return
      await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
}

/**
 * RYT-130: the guided level-up, one transactional write. A failure leaves the sheet as it was;
 * the caller repeats the same request id to retry, so a reply lost on the way never applies twice.
 * A refused write ('stale', 'above-party-level'...) refreshes the sheet and the campaign, whose
 * party level may have moved.
 */
export function useApplyLevelUp() {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: LevelUpInput) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new CampaignSettingsError('unavailable')
      return applyLevelUp(input)
    },
    onSettled: async (_data, error) => {
      if (controller?.getSnapshot().user?.id !== userId) return
      if (!error || (error instanceof CampaignSettingsError && error.reason !== 'unavailable'))
        await cache.invalidateQueries({ queryKey: ['private', userId] })
    },
  })
}

/** RYT-247: the starting kits a class and a background bring in this campaign. */
export const startingKitPreviewQuery = (
  userId: string,
  campaignId: string,
  classKey: string | null,
  backgroundKey: string | null,
) =>
  queryOptions({
    queryKey: [
      'private',
      userId,
      'campaign',
      campaignId,
      'characters',
      'starting-kit',
      classKey ?? '',
      backgroundKey ?? '',
    ],
    queryFn: ({ signal }) => previewStartingKit(campaignId, classKey, backgroundKey, signal),
    staleTime: 60_000,
    retry: (count, error) => !isFinalKitError(error.message) && count < 1,
  })
/** Disabled until a class or a background is known. */
export function useStartingKitPreview(
  campaignId: string,
  classKey: string | null,
  backgroundKey: string | null,
) {
  const { state } = useAuth()
  return useQuery({
    ...startingKitPreviewQuery(state.user?.id ?? '', campaignId, classKey, backgroundKey),
    enabled: Boolean(state.user?.id && (classKey || backgroundKey)),
  })
}

/** Mutation key of the claim, so a screen can tell a claim for its character is on its way. */
export const startingKitClaimKey = (campaignId: string) =>
  ['starting-kit-claim', campaignId] as const

/**
 * RYT-247: a kit given or taken back moves the character's items, equipment, armour class, gold
 * and kit status. Those reads are fetched again (also when no screen shows them yet, so a sheet
 * that opens next never starts from the old ones) before the claim or the undo resolves; the rest
 * of the campaign is marked stale.
 */
export async function refreshAfterKit(
  cache: ReturnType<typeof useQueryClient>,
  userId: string,
  campaignId: string,
  characterId: string,
) {
  await Promise.all(
    [
      inventoryQuery(userId, campaignId, characterId).queryKey,
      startingKitStatusQuery(userId, campaignId, characterId).queryKey,
      sheetQuery(userId, campaignId, characterId).queryKey,
    ].map((queryKey) => cache.invalidateQueries({ queryKey, refetchType: 'all' })),
  )
  await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
}

/**
 * RYT-247: claims a character's starting kit. The caller keeps one request id per choice, so a
 * double tap or a retry after a lost reply never grants twice (the server replays the first
 * answer). Errors carry a `KitErrorReason`. It resolves once the character's reads are fresh.
 */
export function useClaimStartingKit(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    mutationKey: startingKitClaimKey(campaignId),
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: {
      characterId: string
      choice: KitClaimChoice
      requestId: string
    }) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
      return claimStartingKit(campaignId, input.characterId, input.choice, input.requestId)
    },
    onSuccess: async (_kit, input) => {
      if (controller?.getSnapshot().user?.id === userId)
        await refreshAfterKit(cache, userId!, campaignId, input.characterId)
    },
  })
}

/** RYT-247: the DM takes back a starting kit (same request id on a retry). */
export function useUndoStartingKit(campaignId: string) {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { characterId: string; requestId: string }) => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
      return undoStartingKit(campaignId, input.characterId, input.requestId)
    },
    onSettled: (_data, error) => {
      if (controller?.getSnapshot().user?.id !== userId) return
      if (!error || isFinalKitError(error.message))
        void cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
}
