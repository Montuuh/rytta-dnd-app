import { useRef, useState } from 'react'
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { firstRead } from '@/shared/lib/first-read'
import {
  archiveDefinition,
  changeInventory,
  loadDefinitionImpact,
  syncListingPrices,
  loadCatalogue,
  disguiseItem,
  faceCurse,
  listReveals,
  saveItemFace,
  seeReveals,
  itemImageTtlSeconds,
  itemImageUrl,
  listCampaignPortraits,
  listLootBatches,
  deleteLootBatch,
  distributeLoot,
  type LootRequest,
  listLootPeople,
  listRoster,
  listLedger,
  listPricedOrders,
  loadInventory,
  portraitUrl,
  removePortrait,
  uploadPortrait,
  cancelItemProposal,
  importBasicItems,
  loadRemovalImpact,
  setItemEntryHidden,
  setItemsArchived,
  listItemProposals,
  mergeItemDefinitions,
  proposeItem,
  proposeItemChange,
  resolveItemProposal,
  resolveItemChange,
  setItemCopy,
  setProposalImage,
  uploadItemImage,
  discardItemUpload,
  adoptItemImage,
  listTakeablePackItems,
  takePackItem,
  setPlayersTakePackItems,
  type ChangeResolution,
  searchCampaignItems,
  setItemTemplate,
  type ProposalInput,
  type Resolution,
  loadItemPack,
  loadItemPacks,
  undoStartingKit,
  loadStartingKitStatus,
} from './data/repository'
import { buildItemCatalogue } from './domain/pack-items'
import { chunks } from './domain/pack-choice'
import { packImageBlob } from '@/shared/api/pack-images'
import { toItemImage } from './ui/item-image'
import type { ImportItem } from './domain/catalogue'
import type { InventoryAction, ItemDefinition } from './domain/item'
import type { Face } from './domain/secrets'
import { bestSlot, displacedBy, equippedBySlot } from './domain/equipment'
import { knownAfter, lootFailure } from './domain/loot-lines'
import { campaignFollowed, followedPollMs, quietInterval } from '@/shared/lib/live-poll'
import { ledgerPage, type LedgerCursor, type LedgerFilter } from './domain/ledger'
import { newRequestId } from '@/shared/lib/request-id'

export const inventoryQuery = (userId: string, campaignId: string, characterId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'inventory', characterId],
    queryFn: ({ signal, client }) =>
      loadInventory(campaignId, characterId, signal, (now) =>
        client.fetchQuery({
          ...catalogueQuery(userId, campaignId),
          // The campaign's things are by far the most of it, and seldom what changed.
          staleTime: campaignFollowed(campaignId) && !now ? followedPollMs / 2 : 0,
        }),
      ),
    refetchInterval: quietInterval(campaignId, 20_000),
  })
/** RYT-292: the ledger by pages, asked again as the satchel is. Under the satchel's key, so what refreshes
 * one refreshes the other. */
export const ledgerQuery = (
  userId: string,
  campaignId: string,
  characterId: string,
  filter: LedgerFilter,
) =>
  infiniteQueryOptions({
    queryKey: [
      'private',
      userId,
      'campaign',
      campaignId,
      'inventory',
      characterId,
      'ledger',
      filter,
    ],
    queryFn: ({ signal, pageParam }) =>
      listLedger(campaignId, characterId, filter, pageParam, signal),
    initialPageParam: null as LedgerCursor | null,
    getNextPageParam: (last) => {
      const end = last.at(-1)
      return end && last.length >= ledgerPage ? { at: end.created_at, id: end.id } : null
    },
    refetchInterval: quietInterval(campaignId, 20_000),
  })
export const pricedOrdersQuery = (userId: string, campaignId: string, characterId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'inventory', characterId, 'orders'],
    queryFn: ({ signal }) => listPricedOrders(campaignId, characterId, signal),
    staleTime: 60_000,
  })
export const rosterQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'inventory', 'roster'],
    queryFn: ({ signal }) => listRoster(campaignId, signal),
    refetchInterval: quietInterval(campaignId, 20_000),
  })
/** RYT-265: everyone the DM can give things to, who has not come included. */
export const lootPeopleQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'inventory', 'loot-people'],
    queryFn: ({ signal }) => listLootPeople(campaignId, signal),
    refetchInterval: quietInterval(campaignId, 20_000),
  })
export const campaignPortraitsQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'portraits'],
    queryFn: ({ signal }) => listCampaignPortraits(campaignId, signal),
    refetchInterval: 60_000,
  })
/**
 * RYT-292 (L1): wears something that has just reached the satchel: a loose unit of it, found again since taking it
 * says nothing of its row. Answers what went back to the satchel, or null when there was nothing to wear.
 */
export function useWearTaken(campaignId: string) {
  const { state } = useAuth()
  const cache = useQueryClient()
  const action = useInventoryAction(campaignId)
  const wear = async (characterId: string, definitionId: string, customName: string | null) => {
    const satchel = await cache.fetchQuery({
      ...inventoryQuery(state.user?.id ?? '', campaignId, characterId),
      staleTime: 0,
    })
    if (!satchel) return null
    const definitions = new Map(satchel.definitions.map((item) => [item.id, item]))
    const stack = satchel.stacks.find(
      (one) =>
        one.definition_id === definitionId &&
        !one.equipped_slot &&
        one.quantity > 0 &&
        (one.custom_name?.trim() || null) === customName,
    )
    const definition = definitions.get(definitionId)
    const equipped = equippedBySlot(satchel.stacks, definitions)
    const slot = definition && bestSlot(definition.slot_kind, equipped)
    if (!stack || !slot) return null
    const away = displacedBy(definition.slot_kind, slot, equipped)
    await action.mutateAsync({
      kind: 'wear',
      itemId: stack.id,
      expectedRevision: stack.revision,
      slot,
    })
    return away.map((entry) => entry.definition)
  }
  return { wear, pending: action.isPending }
}
/** The portrait path of every face this viewer may see in a campaign, by character id: null for who
 * has none, undefined while that is not known. */
export function useCampaignPortraits(campaignId: string) {
  const { state } = useAuth()
  const query = useQuery({
    ...campaignPortraitsQuery(state.user?.id ?? 'anon', campaignId),
    enabled: Boolean(state.user),
  })
  const none = firstRead(query) ? undefined : null
  return { get: (characterId: string) => query.data?.get(characterId) ?? none }
}
export const portraitQuery = (userId: string, path: string | null) =>
  queryOptions({
    queryKey: ['private', userId, 'portrait', path],
    queryFn: () => portraitUrl(path!),
    enabled: Boolean(path),
    staleTime: 50 * 60_000,
  })

function useGuard() {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  return {
    userId,
    current: () =>
      navigator.onLine && Boolean(userId) && controller?.getSnapshot().user?.id === userId,
  }
}

export function useInventoryAction(campaignId: string) {
  const { userId, current } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (action: InventoryAction) => {
      if (!current()) throw new Error('unavailable')
      try {
        return await changeInventory(campaignId, action)
      } catch (failure) {
        // RYT-293: a curse that refuses something is told with the refusal.
        if (failure instanceof Error && failure.message === 'cursed' && 'itemId' in action)
          await faceCurse(campaignId, action.itemId).catch(() => undefined)
        throw failure
      }
    },
    onSettled: async (_data, error) => {
      if (
        !current() ||
        (error && !['stale', 'conflict', 'occupied', 'cursed'].includes(error.message))
      )
        return
      // Equipment moves AC on the sheet, so refresh the whole campaign character scope.
      await Promise.all([
        cache.invalidateQueries({
          queryKey: ['private', userId, 'campaign', campaignId],
        }),
        cache.invalidateQueries({
          queryKey: ['private', userId, 'campaign', campaignId, 'characters'],
        }),
      ])
    },
  })
}

export function usePortraitUpload(campaignId: string, characterId: string) {
  const { userId, current } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (image: Blob) => {
      if (!current()) throw new Error('unavailable')
      return uploadPortrait(campaignId, characterId, image)
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
}

export function usePortraitRemove(campaignId: string, characterId: string) {
  const { userId, current } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async () => {
      if (!current()) throw new Error('unavailable')
      return removePortrait(campaignId, characterId)
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
}

/** RYT-293: what was found out of the reader's own things and they have not seen yet. */
export const revealsQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'reveals'],
    queryFn: ({ signal }) => listReveals(campaignId, signal),
    refetchInterval: quietInterval(campaignId, 30_000),
  })
export function useSeeReveals(campaignId: string) {
  const { userId, current } = useGuard()
  const cache = useQueryClient()
  return async (ids: string[]) => {
    const key = revealsQuery(userId ?? '', campaignId).queryKey
    // Seen once it has been on the screen: an answer that does not come shows it again another time, no more.
    cache.setQueryData(key, (now) => now?.filter((one) => !ids.includes(one.id)))
    if (current()) await seeReveals(campaignId, ids).catch(() => undefined)
  }
}
/** RYT-293, the DM: what the storeroom remembers that an item seems. */
export function useItemFace(campaignId: string) {
  const { userId, current } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { definitionId: string; face: Face | null }) => {
      if (!current()) throw new Error('unavailable')
      await saveItemFace(campaignId, input.definitionId, input.face)
    },
    onSuccess: () =>
      cache.invalidateQueries({ queryKey: catalogueQuery(userId ?? '', campaignId).queryKey }),
  })
}
/** RYT-293, the DM: the definition to give so that its Player sees what it seems. */
export function useDisguise(campaignId: string) {
  const { userId, current } = useGuard()
  const cache = useQueryClient()
  return async (item: ItemDefinition, face: Face): Promise<ItemDefinition> => {
    if (!current()) throw new Error('unavailable')
    const id = await disguiseItem(campaignId, item.id, face)
    if (id === item.id) return item
    const after = await cache.fetchQuery({
      ...catalogueQuery(userId ?? '', campaignId),
      staleTime: 0,
    })
    const made = after.find((one) => one.id === id)
    if (!made) throw new Error('unavailable')
    return made
  }
}

export const catalogueQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'catalogue'],
    queryFn: ({ signal }) => loadCatalogue(campaignId, signal),
    refetchInterval: quietInterval(campaignId, 20_000),
  })
export const definitionImpactQuery = (userId: string, campaignId: string, definitionId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'catalogue', 'impact', definitionId],
    queryFn: ({ signal }) => loadDefinitionImpact(campaignId, definitionId, signal),
    staleTime: 0,
    retry: false,
  })

/** RYT-032 soft delete and price sync; both refresh the campaign scope (shops and satchels). */
export function useItemLifecycle(campaignId: string) {
  const { userId, current } = useGuard()
  const cache = useQueryClient()
  const refresh = async () => {
    if (current())
      await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
  }
  const archive = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { definitionId: string; revision: number; requestId: string }) => {
      if (!current()) throw new Error('unavailable')
      return archiveDefinition(campaignId, input.definitionId, input.revision, input.requestId)
    },
    onSettled: refresh,
  })
  const syncPrices = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: {
      definitionId: string
      listingIds: string[]
      price: number
      requestId: string
    }) => {
      if (!current()) throw new Error('unavailable')
      return syncListingPrices(
        campaignId,
        input.definitionId,
        input.listingIds,
        input.price,
        input.requestId,
      )
    },
    onSettled: refresh,
  })
  return { archive, syncPrices }
}

/** Re-sign ten minutes before the signed URL expires; signing is batched per screen. */
export const itemImageRefreshMs = (itemImageTtlSeconds - 600) * 1000
export const itemImageQuery = (userId: string | undefined, path?: string | null) =>
  queryOptions({
    queryKey: ['private', userId, 'item-image', path],
    queryFn: () => itemImageUrl(path!),
    enabled: Boolean(userId && path),
    staleTime: itemImageRefreshMs,
    refetchInterval: itemImageRefreshMs,
    retry: false,
  })

// RYT-104/105 catalogue: search, templates, basic import, proposals and merges.
export const catalogueSearchQuery = (
  userId: string,
  campaignId: string,
  search: string,
  limit = 50,
) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'catalogue', 'search', search, limit],
    queryFn: ({ signal }) => searchCampaignItems(campaignId, search, limit, signal),
    staleTime: 15_000,
    placeholderData: (previous) => previous,
  })
export const proposalsQuery = (userId: string, campaignId: string, characterId: string | null) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'proposals', characterId ?? 'all'],
    queryFn: ({ signal }) => listItemProposals(campaignId, characterId, signal),
    refetchInterval: quietInterval(campaignId, 20_000),
  })

/** Every catalogue write refreshes the whole campaign scope: satchels, shops and the storeroom. */
function useCatalogueMutation<Input, Output>(
  campaignId: string,
  run: (input: Input) => Promise<Output>,
) {
  const { userId, current } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: Input) => {
      if (!current()) throw new Error('unavailable')
      return run(input)
    },
    onSettled: async () => {
      if (current())
        await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
}

export function useItemTemplate(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    (input: { definitionId: string; template: boolean; revision: number; requestId: string }) =>
      setItemTemplate(
        campaignId,
        input.definitionId,
        input.template,
        input.revision,
        input.requestId,
      ),
  )
}
/**
 * DM import of basic catalogue items. Errors are Error('cents') when the server does not take
 * cent prices yet, else the inventory codes ('forbidden', 'unavailable'…).
 */
export function useBasicImport(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    (input: { items: ImportItem[]; requestId: string; updateExisting?: boolean }) =>
      importBasicItems(campaignId, input.items, input.requestId, input.updateExisting),
  )
}

/** RYT-228: takes storeroom items out (archived) or brings them back, in one request. */
export function useSetItemsArchived(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    (input: { definitionIds: string[]; archived: boolean; requestId: string }) =>
      setItemsArchived(campaignId, input.definitionIds, input.archived, input.requestId),
  )
}
/** RYT-228: who carries and which shops list the items about to be taken out. */
export const removalImpactQuery = (userId: string, campaignId: string, definitionIds: string[]) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'catalogue', 'removal', definitionIds],
    queryFn: async ({ signal }) =>
      (
        await Promise.all(
          chunks(definitionIds).map((chunk) => loadRemovalImpact(campaignId, chunk, signal)),
        )
      ).flat(),
    staleTime: 0,
    retry: false,
  })
/** RYT-228: hides a pack item in the campaign or shows it again; the item lists refresh. */
export function useItemEntryHidden(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    (input: { packId: string; entryKey: string; hidden: boolean }) =>
      setItemEntryHidden(campaignId, input.packId, input.entryKey, input.hidden),
  )
}

/**
 * RYT-166: the items of the packs the campaign enabled, without hidden ones, shaped as the bundled
 * catalogue (DM only). Content changes refresh it with the rest of the campaign.
 */
export const campaignItemCatalogueQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'item-packs'],
    queryFn: async ({ signal }) => {
      const packs = (await loadItemPacks(campaignId, signal)).filter((pack) => pack.enabled)
      const parts = await Promise.all(
        packs.map(async (pack) => ({
          pack,
          entries: (await loadItemPack(campaignId, pack, signal)).entries,
        })),
      )
      return buildItemCatalogue(parts)
    },
    staleTime: 5 * 60_000,
  })
export function useCampaignItemCatalogue(campaignId: string, enabled = true) {
  const { state } = useAuth()
  return useQuery({ ...campaignItemCatalogueQuery(state.user?.id ?? '', campaignId), enabled })
}

/**
 * Sends the proposal, then its picture (RYT-220). The proposal stands when only the picture fails:
 * `pictureFailed` tells the form to say so.
 */
async function withPicture(
  campaignId: string,
  sent: { id: string; revision: number },
  image: Blob | undefined,
  requestId: string,
) {
  if (!image) return { ...sent, pictureFailed: false }
  let path: string | null = null
  try {
    path = await uploadItemImage(campaignId, sent.id, image)
    await setProposalImage(campaignId, sent, path, requestId)
    return { ...sent, pictureFailed: false }
  } catch {
    if (path) await discardItemUpload(campaignId, path).catch(() => {})
    return { ...sent, pictureFailed: true }
  }
}
export function useProposeItem(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    async (input: ProposalInput & { image?: Blob; imageRequestId: string }) =>
      withPicture(
        campaignId,
        await proposeItem(campaignId, input),
        input.image,
        input.imageRequestId,
      ),
  )
}
/** RYT-224: a change to an item a character carries, with an optional new picture. */
export function useProposeChange(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    async (input: {
      itemId: string
      draft: Record<string, unknown>
      requestId: string
      image?: Blob
      imageRequestId: string
    }) =>
      withPicture(
        campaignId,
        await proposeItemChange(campaignId, input.itemId, input.draft, input.requestId),
        input.image,
        input.imageRequestId,
      ),
  )
}
export function useResolveChange(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    (input: {
      proposal: { id: string; revision: number }
      decision: ChangeResolution & { note: string }
      requestId: string
    }) => resolveItemChange(campaignId, input.proposal, input.decision, input.requestId),
  )
}
/**
 * RYT-224: the Player's own name, notes and picture for one copy. `image` undefined keeps the
 * stored picture, null removes it, a Blob replaces it.
 */
export function useItemCopy(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    async (input: {
      stack: { id: string; revision: number; image_path: string | null }
      customName: string
      notes: string
      image: Blob | null | undefined
      requestId: string
    }) => {
      const path =
        input.image === undefined
          ? input.stack.image_path
          : input.image === null
            ? null
            : await uploadItemImage(campaignId, input.stack.id, input.image)
      try {
        const saved = await setItemCopy(
          campaignId,
          input.stack,
          { customName: input.customName, notes: input.notes, imagePath: path },
          input.requestId,
        )
        const previous = input.stack.image_path
        if (previous && previous !== saved.image_path)
          await discardItemUpload(campaignId, previous).catch(() => {})
        return saved
      } catch (failure) {
        if (path && path !== input.stack.image_path)
          await discardItemUpload(campaignId, path).catch(() => {})
        throw failure
      }
    },
  )
}
export const takeablePackItemsQuery = (userId: string, campaignId: string, search: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'takeable-pack-items', search],
    queryFn: ({ signal }) => listTakeablePackItems(campaignId, search, signal),
    staleTime: 30_000,
  })
export function useTakePackItem(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    (input: {
      characterId: string
      item: { pack_id: string; key: string }
      amount: number
      requestId: string
    }) => takePackItem(campaignId, input.characterId, input.item, input.amount, input.requestId),
  )
}
/**
 * RYT-223: copies the pack picture of storeroom items into the campaign's own pictures, one by
 * one; items that already have a picture are left alone. Says how many were copied and failed.
 */
export function useCopyPackPictures(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    async (items: { definitionId: string; packPath: string }[]) => {
      let copied = 0
      let failed = 0
      for (const item of items)
        try {
          const image = await toItemImage(await packImageBlob(item.packPath))
          if (await adoptItemImage(campaignId, item.definitionId, image)) copied += 1
        } catch {
          failed += 1
        }
      return { copied, failed }
    },
  )
}
/** RYT-220: the DM merged a proposal and keeps its picture on the item it went to. */
export function useTakeProposalPicture(campaignId: string) {
  return useCatalogueMutation(campaignId, async (input: { definitionId: string; path: string }) => {
    const response = await fetch(await itemImageUrl(input.path))
    if (!response.ok) throw new Error('unavailable')
    await adoptItemImage(campaignId, input.definitionId, await response.blob(), true)
  })
}
export function useSetPlayersTakePackItems(campaignId: string) {
  return useCatalogueMutation(campaignId, (enabled: boolean) =>
    setPlayersTakePackItems(campaignId, enabled),
  )
}
export function useCancelProposal(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    (input: { proposalId: string; revision: number; requestId: string }) =>
      cancelItemProposal(campaignId, input.proposalId, input.revision, input.requestId),
  )
}
export function useResolveProposal(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    (input: {
      proposal: { id: string; revision: number }
      decision: Resolution & { note: string }
      requestId: string
    }) => resolveItemProposal(campaignId, input.proposal, input.decision, input.requestId),
  )
}
export function useMergeItems(campaignId: string) {
  return useCatalogueMutation(
    campaignId,
    (input: {
      source: { id: string; revision: number }
      target: { id: string; revision: number }
      requestId: string
    }) => mergeItemDefinitions(campaignId, input.source, input.target, input.requestId),
  )
}

/** RYT-105: pending proposals of the campaign, for the DM's storeroom entry points. */
export function usePendingProposalCount(campaignId: string, enabled: boolean) {
  const { state } = useAuth()
  const query = useQuery({
    ...proposalsQuery(state.user?.id ?? 'anon', campaignId, null),
    enabled: enabled && Boolean(state.user),
  })
  return query.data?.filter((proposal) => proposal.status === 'pending').length ?? 0
}

export const lootBatchesQuery = (userId: string, campaignId: string, after: string | null) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'loot-batches', after],
    queryFn: ({ signal }) => listLootBatches(campaignId, after, signal),
  })
export type SentLoot<Screen> = { request: LootRequest; screen: Screen }
/**
 * What left and has no answer yet. It outlives the screen: closed and opened again, the same place goes
 * on from there instead of delivering it a second time.
 */
export type Unanswered<Screen> = {
  read: () => SentLoot<Screen> | null
  write: (sent: SentLoot<Screen> | null) => void
}
const unanswered = new Map<string, SentLoot<unknown>>()

/**
 * Hands loot out, once. A second press while it is on its way does nothing. A delivery without an
 * answer (`lost`) may be done: until the server says, that same request is the only one that can be
 * sent, whoever shows it does not let it be edited, and `screen` brings back what was on it.
 */
export function useLootDelivery<Screen>(
  campaignId: string,
  place: string,
  /** Where the place keeps it, when it must also outlive the tab. */
  kept?: Unanswered<Screen>,
) {
  const { userId, current } = useGuard()
  const cache = useQueryClient()
  const key = `${userId}:${campaignId}:${place}`
  const keep: Unanswered<Screen> = kept ?? {
    read: () => (unanswered.get(key) as SentLoot<Screen> | undefined) ?? null,
    write: (sent) => void (sent ? unanswered.set(key, sent) : unanswered.delete(key)),
  }
  const [held, setHeld] = useState(keep.read)
  const sending = useRef(false)
  // The same delivery after a refusal keeps its id.
  const last = useRef<{ draft: string; id: string } | null>(null)
  const grant = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({ request, again }: { request: LootRequest; again: boolean }) => {
      try {
        if (!navigator.onLine) throw new Error('offline')
        if (!current()) throw new Error('forbidden')
        return await distributeLoot(campaignId, request)
      } catch (error) {
        throw new Error(knownAfter(again, lootFailure((error as Error).message)), { cause: error })
      }
    },
    onSettled: async () => {
      if (current())
        await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
  const failure = grant.error ? lootFailure(grant.error.message) : held ? ('lost' as const) : null
  return {
    /** The id of what was delivered, or null when it was not. */
    send: async (draft: Omit<LootRequest, 'requestId'>, screen: Screen) => {
      if (sending.current) return null
      // Another tab sent it meanwhile: that delivery is the one to ask about.
      const other = held ? null : keep.read()
      if (other) {
        setHeld(other)
        return null
      }
      const text = JSON.stringify(draft)
      if (last.current?.draft !== text) last.current = { draft: text, id: newRequestId() }
      const sent = held ?? { request: { ...draft, requestId: last.current.id }, screen }
      sending.current = true
      keep.write(sent)
      let lost = false
      try {
        await grant.mutateAsync({ request: sent.request, again: held !== null })
        last.current = null
        return sent.request.requestId
      } catch (error) {
        lost = lootFailure((error as Error).message) === 'lost'
        return null
      } finally {
        if (!lost) keep.write(null)
        setHeld(lost ? sent : null)
        sending.current = false
      }
    },
    /** What was on the screen when what has no answer was sent. */
    held: held?.screen ?? null,
    busy: () => sending.current,
    pending: grant.isPending,
    failure,
    failedAt: grant.isError ? grant.submittedAt : 0,
    /** Something changed since: the last failure no longer applies. What has no answer stays. */
    edited: () => {
      if (grant.isError && !held) grant.reset()
    },
  }
}

export function useDeleteLootBatch(campaignId: string) {
  return useCatalogueMutation(campaignId, (input: { id: string; requestId: string }) =>
    deleteLootBatch(campaignId, input.id, input.requestId),
  )
}

/** RYT-247: the DM takes back a starting kit. Items, gold and the sheet's armour class move, so
 * the campaign is read again; a refusal that cannot change (already undone) refreshes it too. */
export function useStartingKitUndo(campaignId: string) {
  const { userId, current } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { characterId: string; requestId: string }) => {
      if (!current()) throw new Error('unavailable')
      return undoStartingKit(campaignId, input.characterId, input.requestId)
    },
    onSettled: async (_data, error, input) => {
      if (!current() || (error && error.message === 'unavailable')) return
      // The character's items and kit status are read again even where no screen shows them yet.
      await Promise.all(
        [
          inventoryQuery(userId!, campaignId, input.characterId).queryKey,
          startingKitStatusQuery(userId!, campaignId, input.characterId).queryKey,
        ].map((queryKey) => cache.invalidateQueries({ queryKey, refetchType: 'all' })),
      )
      await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    },
  })
}

/** RYT-247: a character's starting kit as the server sees it. Claims and undos refresh it with
 * the rest of the campaign. */
export const startingKitStatusQuery = (userId: string, campaignId: string, characterId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'starting-kit-status', characterId],
    queryFn: ({ signal }) => loadStartingKitStatus(campaignId, characterId, signal),
    staleTime: 30_000,
    retry: (count, error) => error.message === 'unavailable' && count < 1,
  })
