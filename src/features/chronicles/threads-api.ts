import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { liveChannelUp, livePollInterval } from '@/shared/lib/live-poll'
import { chroniclesScope, useChronicleAccess } from './api'
import { chroniclesChannelKey, restoreRevision } from './data/repository'
import {
  deleteKind,
  deletePlot,
  deleteSticky,
  deleteThread,
  deleteZone,
  getThreadMap,
  listElementHistory,
  movePeople,
  saveKind,
  savePlot,
  saveSticky,
  saveThread,
  saveZone,
  type MapElementKind,
} from './data/threads-repository'
import type {
  KindDraft,
  MoveItem,
  PlotDraft,
  Position,
  StickyDraft,
  ThreadDraft,
  ThreadMap,
  ZoneDraft,
} from './domain/threads'

/** Under the chronicle's scope, so its live signal refreshes the map too. */
export const threadMapScope = (userId: string, campaignId: string) =>
  [...chroniclesScope(userId, campaignId), 'map'] as const

/** RYT-214: the map of threads, refreshed live while Crónicas is open. */
export function useThreadMap() {
  const { campaign, userId, open } = useChronicleAccess()
  const { i18n } = useTranslation()
  return useQuery({
    queryKey: threadMapScope(userId, campaign.id),
    queryFn: ({ signal }) => getThreadMap(campaign.id, i18n.language, signal),
    enabled: open,
    refetchInterval: () =>
      livePollInterval(liveChannelUp(chroniclesChannelKey(campaign.id)), 30_000),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  })
}

export function useElementHistory(kind: MapElementKind, id: string | null) {
  const { campaign, userId, open } = useChronicleAccess()
  return useQuery({
    queryKey: [...threadMapScope(userId, campaign.id), 'history', kind, id ?? ''],
    queryFn: ({ signal }) => listElementHistory(campaign.id, kind, id!, signal),
    enabled: open && id !== null,
    retry: 1,
  })
}

type Collection = 'kinds' | 'threads' | 'stickies' | 'zones' | 'plots'
type Item = { id: string }

/** Every write of the map. Each answer replaces its element; a refused write reloads the map. */
export function useThreadWrites() {
  const { campaign, userId } = useChronicleAccess()
  const { controller } = useAuth()
  const cache = useQueryClient()
  const scope = threadMapScope(userId, campaign.id)
  const same = () => !!userId && controller?.getSnapshot().user?.id === userId
  const check = () => {
    if (!navigator.onLine || !same()) throw new Error('unavailable')
  }
  const edit = (change: (map: ThreadMap) => ThreadMap) => {
    if (same()) cache.setQueryData<ThreadMap>(scope, (map) => (map ? change(map) : map))
  }
  const put = <T extends Item>(key: Collection, item: T) =>
    edit((map) => {
      const list = map[key] as unknown as T[]
      const at = list.findIndex((x) => x.id === item.id)
      const next = at < 0 ? [...list, item] : list.map((x, i) => (i === at ? item : x))
      return { ...map, [key]: next }
    })
  const drop = (key: Collection, id: string) =>
    edit((map) => ({ ...map, [key]: (map[key] as Item[]).filter((x) => x.id !== id) }))
  const recover = async (error: Error) => {
    if (same() && error.message !== 'invalid') await cache.invalidateQueries({ queryKey: scope })
  }
  const options = { retry: false, networkMode: 'always', onError: recover } as const
  const c = campaign.id

  const kind = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: KindDraft }) => {
      check()
      return saveKind(c, input.id, input.revision, input.draft)
    },
    onSuccess: (saved) => put('kinds', saved),
  })
  const removeKind = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number; moveTo: string | null }) => {
      check()
      await deleteKind(c, input.id, input.revision, input.moveTo)
      return input
    },
    // Moved threads changed revision: read the map again.
    onSuccess: async (input) => {
      drop('kinds', input.id)
      await cache.invalidateQueries({ queryKey: scope, exact: true })
    },
  })
  const thread = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: ThreadDraft }) => {
      check()
      return saveThread(c, input.id, input.revision, input.draft)
    },
    onSuccess: (saved) => put('threads', saved),
  })
  const removeThread = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number }) => {
      check()
      await deleteThread(c, input.id, input.revision)
      return input.id
    },
    onSuccess: (id) =>
      edit((map) => ({
        ...map,
        threads: map.threads.filter((t) => t.id !== id),
        // Its notes become loose.
        stickies: map.stickies.map((s) => (s.thread_id === id ? { ...s, thread_id: null } : s)),
      })),
  })
  const sticky = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: StickyDraft }) => {
      check()
      return saveSticky(c, input.id, input.revision, input.draft)
    },
    onSuccess: (saved) => put('stickies', saved),
  })
  const removeSticky = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number }) => {
      check()
      await deleteSticky(c, input.id, input.revision)
      return input.id
    },
    onSuccess: (id) => drop('stickies', id),
  })
  const zone = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: ZoneDraft }) => {
      check()
      return saveZone(c, input.id, input.revision, input.draft)
    },
    onSuccess: (saved) => put('zones', saved),
  })
  const removeZone = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number }) => {
      check()
      await deleteZone(c, input.id, input.revision)
      return input.id
    },
    onSuccess: (id) => drop('zones', id),
  })
  const plot = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: PlotDraft }) => {
      check()
      return savePlot(c, input.id, input.revision, input.draft)
    },
    onSuccess: (saved) => put('plots', saved),
  })
  const removePlot = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number }) => {
      check()
      await deletePlot(c, input.id, input.revision)
      return input.id
    },
    onSuccess: (id) => drop('plots', id),
  })
  const move = useMutation({
    ...options,
    mutationFn: async (items: (MoveItem & { revision: number | null })[]) => {
      check()
      return movePeople(c, items)
    },
    onSuccess: (moved) =>
      edit((map) => {
        const byId = new Map(map.positions.map((p) => [p.person_id, p]))
        for (const item of moved)
          if ('removed' in item) byId.delete(item.person_id)
          else byId.set(item.person_id, item as Position)
        return { ...map, positions: [...byId.values()] }
      }),
  })
  const restore = useMutation({
    ...options,
    mutationFn: async (revision: number) => {
      check()
      await restoreRevision(c, revision)
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: chroniclesScope(userId, c) })
    },
  })
  return {
    kind,
    removeKind,
    thread,
    removeThread,
    sticky,
    removeSticky,
    zone,
    removeZone,
    plot,
    removePlot,
    move,
    restore,
    /** The map as cached now, for undo to read current revisions. */
    current: () => cache.getQueryData<ThreadMap>(scope),
  }
}
export type ThreadWrites = ReturnType<typeof useThreadWrites>
