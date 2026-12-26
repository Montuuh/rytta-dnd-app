import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { liveChannelUp, livePollInterval } from '@/shared/lib/live-poll'
import { chroniclesScope, dmPollMs, useChronicleAccess } from './api'
import {
  applyBatch,
  chroniclesChannelKey,
  redactRevision,
  restoreRevision,
} from './data/repository'
import type { BatchOp } from './domain/faction-convert'
import {
  arrangeMap,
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
  setMapSecret,
  undoArrangement,
  type MapElementKind,
} from './data/threads-repository'
import type {
  Arranged,
  ArrangePayload,
  KindDraft,
  MoveItem,
  PlotDraft,
  Position,
  StickyDraft,
  ThreadDraft,
  ThreadKind,
  ThreadMap,
  Zone,
  ZoneDraft,
} from './domain/threads'

/** Under the chronicle's scope, so its live signal refreshes the map too. */
export const threadMapScope = (userId: string, campaignId: string) =>
  [...chroniclesScope(userId, campaignId), 'map'] as const

/** RYT-214: the map of threads, refreshed live while Crónicas is open. */
export function useThreadMap(enabled = true) {
  const { campaign, userId, open } = useChronicleAccess()
  const { i18n } = useTranslation()
  return useQuery({
    queryKey: threadMapScope(userId, campaign.id),
    queryFn: ({ signal }) => getThreadMap(campaign.id, i18n.language, signal),
    enabled: open && enabled,
    // DM-only changes move no signal, so the DM's other device polls as the cast does.
    refetchInterval: () =>
      campaign.role === 'dm'
        ? dmPollMs
        : livePollInterval(liveChannelUp(chroniclesChannelKey(campaign.id)), 30_000),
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
/**
 * RYT-240: thread, membership and person writes as one step (the conversion assistant and its
 * undo). The cast and the map reload once it is done, whatever the answer.
 */
export function useChronicleBatch() {
  const { campaign, userId } = useChronicleAccess()
  const { controller } = useAuth()
  const cache = useQueryClient()
  const scope = threadMapScope(userId, campaign.id)
  const same = () => !!userId && controller?.getSnapshot().user?.id === userId
  return useMutation({
    mutationKey: [...scope, 'write'],
    retry: false,
    networkMode: 'always',
    mutationFn: async (operations: BatchOp[]) => {
      if (!navigator.onLine || !same()) throw new Error('unavailable')
      return applyBatch(campaign.id, operations)
    },
    onSettled: async () => {
      if (same()) await cache.invalidateQueries({ queryKey: chroniclesScope(userId, campaign.id) })
    },
  })
}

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
  // Every write shares one key, so the map knows when none is in flight.
  const writeKey = [...scope, 'write'] as const
  const writing = useIsMutating({ mutationKey: writeKey }) > 0
  const options = {
    retry: false,
    networkMode: 'always',
    mutationKey: writeKey,
    onError: recover,
  } as const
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
  // One transaction for many elements; the answer holds only what the caller may see.
  const merge = (done: Arranged) =>
    edit((map) => {
      const by = <T>(list: T[], key: (x: T) => string, touched: T[]) => {
        const byId = new Map(list.map((x) => [key(x), x]))
        for (const x of touched) byId.set(key(x), x)
        return [...byId.values()]
      }
      return {
        ...map,
        positions: by(
          map.positions,
          (p) => p.person_id,
          done.people.filter((p): p is Position => !('removed' in p)),
        ).filter((p) => !done.people.some((x) => 'removed' in x && x.person_id === p.person_id)),
        zones: by(map.zones, (z) => z.id, done.zones),
        plots: by(map.plots, (p) => p.id, done.plots),
        stickies: by(map.stickies, (s) => s.id, done.stickies),
      }
    })
  const arrange = useMutation({
    ...options,
    mutationFn: async (payload: ArrangePayload) => {
      check()
      return arrangeMap(c, payload)
    },
    // A poll started before the call must not bring the old places back over the answer.
    onMutate: () => cache.cancelQueries({ queryKey: scope, exact: true }),
    onSuccess: merge,
  })
  const undoArrange = useMutation({
    ...options,
    mutationFn: async (id: string) => {
      check()
      return undoArrangement(c, id)
    },
    onMutate: () => cache.cancelQueries({ queryKey: scope, exact: true }),
    onSuccess: merge,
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
  // D2 A: the DM erases a change from the history.
  const redact = useMutation({
    ...options,
    mutationFn: async (revision: number) => {
      check()
      await redactRevision(c, revision)
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: chroniclesScope(userId, c) })
    },
  })
  // D3 A: the DM hides a kind or a zone from Players. A hidden kind takes its threads along.
  const secret = useMutation({
    ...options,
    mutationFn: async (input: {
      element: 'kind' | 'zone'
      id: string
      revision: number
      secret: boolean
    }) => {
      check()
      return {
        element: input.element,
        saved: await setMapSecret(c, input.element, input.id, input.revision, input.secret),
      }
    },
    onSuccess: ({ element, saved }) => {
      if (element === 'kind') put('kinds', saved as ThreadKind)
      else put('zones', saved as Zone)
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
    arrange,
    undoArrange,
    restore,
    redact,
    secret,
    /** Whether any write of the map is in flight. */
    writing,
    /** The map as cached now, for undo to read current revisions. */
    current: () => cache.getQueryData<ThreadMap>(scope),
  }
}
export type ThreadWrites = ReturnType<typeof useThreadWrites>
