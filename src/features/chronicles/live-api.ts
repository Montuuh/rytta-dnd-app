import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { liveChannelUp, livePollInterval } from '@/shared/lib/live-poll'
import { albumScope } from './album-api'
import { chroniclesScope, useChronicleAccess } from './api'
import { addPicture, uploadPictureFiles } from './data/album-repository'
import {
  dropPicture,
  keepPicture,
  queuedNote,
  readPicture,
  readQueue,
  writeQueue,
  type QueuedNote,
} from './data/live-queue'
import {
  addLiveNote,
  closeSession,
  deleteLiveNote,
  getLive,
  getSessionNotes,
  liveChannelKey,
  openSession,
  subscribeLive,
  type CloseDraft,
} from './data/live-repository'
import type { EncodedPicture } from './data/album-repository'
import {
  lastingRefusal,
  liveCode,
  type Live,
  type LiveNote,
  type LiveNotePayload,
} from './domain/live'

/** RYT-218: under the chronicle's key, so a cast reload refreshes the notes too. */
export const liveScope = (userId: string, campaignId: string) =>
  [...chroniclesScope(userId, campaignId), 'live'] as const
const sessionNotesKey = (userId: string, campaignId: string, chapterId: string) =>
  [...liveScope(userId, campaignId), 'chapter', chapterId] as const

/** The open session and its notes, live on every campaign screen while `enabled`. */
export function useLive(enabled: boolean) {
  const { campaign, userId, open } = useChronicleAccess()
  const cache = useQueryClient()
  const on = open && enabled
  useEffect(() => {
    if (!on) return
    return subscribeLive(campaign.id, () => {
      void cache.invalidateQueries({ queryKey: liveScope(userId, campaign.id) })
    })
  }, [cache, campaign.id, on, userId])
  return useQuery({
    queryKey: liveScope(userId, campaign.id),
    queryFn: ({ signal }) => getLive(campaign.id, signal),
    enabled: on,
    refetchInterval: () => livePollInterval(liveChannelUp(liveChannelKey(campaign.id)), 30_000),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  })
}

/** The notes a chapter was drafted from, read only (S10 A). */
export function useSessionNotes(chapterId: string | null) {
  const { campaign, userId, open } = useChronicleAccess()
  return useQuery({
    queryKey: sessionNotesKey(userId, campaign.id, chapterId ?? ''),
    queryFn: ({ signal }) => getSessionNotes(campaign.id, chapterId!, signal),
    enabled: open && chapterId !== null,
    retry: 1,
  })
}

/** Whether a session's close made this chapter: another close never writes in it (T4). */
export function useMadeByClose() {
  const { campaign, userId } = useChronicleAccess()
  const cache = useQueryClient()
  return async (chapterId: string) => {
    const { session } = await cache.fetchQuery({
      queryKey: sessionNotesKey(userId, campaign.id, chapterId),
      queryFn: ({ signal }) => getSessionNotes(campaign.id, chapterId, signal),
      retry: 1,
    })
    return session !== null
  }
}

export type SentNote = { queued: QueuedNote; note: LiveNote | null; fresh: boolean }

/**
 * The device's queue of notes and its sending (S7 A): one note at a time, in the order they were
 * taken, each once. A refusal that would repeat marks the note failed; a lost connection waits.
 */
export function useLiveQueue() {
  const { campaign, userId, open } = useChronicleAccess()
  const { controller } = useAuth()
  const cache = useQueryClient()
  const [queue, setQueue] = useState<QueuedNote[]>(() =>
    userId ? readQueue(userId, campaign.id) : [],
  )
  const [stored, setStored] = useState(true)
  const sending = useRef(false)
  /** The last note this device sent, for the milestone's Undo. */
  const [sent, setSent] = useState<SentNote | null>(null)
  const same = useCallback(
    () => !!userId && controller?.getSnapshot().user?.id === userId,
    [controller, userId],
  )

  const reload = useCallback(
    () => setQueue(userId ? readQueue(userId, campaign.id) : []),
    [campaign.id, userId],
  )
  const edit = useCallback(
    (change: (current: QueuedNote[]) => QueuedNote[]) => {
      const next = change(readQueue(userId, campaign.id))
      setStored(writeQueue(userId, campaign.id, next))
      setQueue(next)
    },
    [campaign.id, userId],
  )

  const put = useCallback(
    (note: LiveNote | null, session: Live['session']) => {
      cache.setQueryData<Live>(liveScope(userId, campaign.id), (live) => {
        if (!live || !session) return live
        const notes = live.session?.id === session.id ? live.notes : []
        return {
          ...live,
          session,
          notes:
            note && !notes.some((n) => n.id === note.id)
              ? [...notes, note].sort((a, b) => a.noted_at.localeCompare(b.noted_at))
              : notes,
        }
      })
    },
    [cache, campaign.id, userId],
  )

  const sendOne = useCallback(
    async (item: QueuedNote) => {
      if (item.picture && !item.picture.recorded && item.payload.picture_id) {
        const files = await readPicture(item.id).catch(() => null)
        if (!files) throw new Error('gone')
        const live = cache.getQueryData<Live>(liveScope(userId, campaign.id))
        const paths = await uploadPictureFiles(
          campaign.id,
          item.payload.picture_id,
          files,
          () => undefined,
        )
        await addPicture(
          campaign.id,
          item.payload.picture_id,
          {
            episode: live?.session?.episode ?? live?.next_episode ?? null,
            caption: item.picture.caption,
            alt: item.picture.caption,
            albums: [],
            people: item.picture.people,
            dm_only: false,
          },
          { ...paths, width: files.width, height: files.height },
        )
        edit((q) =>
          q.map((n) =>
            n.id === item.id && n.picture ? { ...n, picture: { ...n.picture, recorded: true } } : n,
          ),
        )
      }
      return addLiveNote(campaign.id, item.id, item.payload)
    },
    [cache, campaign.id, edit, userId],
  )

  const flush = useCallback(async () => {
    if (sending.current || !open || !same() || !navigator.onLine) return
    sending.current = true
    let touched = false
    try {
      for (;;) {
        const item = readQueue(userId, campaign.id).find((n) => !n.failed)
        if (!item) break
        try {
          const answer = await sendOne(item)
          if (!same()) break
          touched = true
          edit((q) => q.filter((n) => n.id !== item.id))
          void dropPicture(item.id)
          put(answer.note, answer.session)
          const fresh = Date.now() - Date.parse(item.payload.noted_at) < 120_000
          setSent({ queued: item, note: answer.note, fresh })
        } catch (error) {
          const code = liveCode(error instanceof Error ? error.message : '')
          if (!lastingRefusal(code)) break
          edit((q) => q.map((n) => (n.id === item.id ? { ...n, failed: code } : n)))
        }
      }
    } finally {
      sending.current = false
      if (touched) {
        const scope = chroniclesScope(userId, campaign.id)
        void cache.invalidateQueries({ queryKey: liveScope(userId, campaign.id) })
        void cache.invalidateQueries({ queryKey: scope, exact: true })
        void cache.invalidateQueries({ queryKey: albumScope(userId, campaign.id) })
      }
    }
  }, [cache, campaign.id, edit, open, put, same, sendOne, userId])

  // Sends what waits when the connection returns, when another tab changes the queue, and every
  // half minute while anything waits.
  useEffect(() => {
    if (!open) return
    void flush()
    const online = () => void flush()
    const storage = (event: StorageEvent) => {
      if (event.key?.startsWith('rytta:live-notes:')) reload()
    }
    window.addEventListener('online', online)
    window.addEventListener('storage', storage)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('storage', storage)
    }
  }, [flush, open, reload])
  const waiting = queue.some((n) => !n.failed)
  useEffect(() => {
    if (!waiting) return
    const id = window.setInterval(() => void flush(), 30_000)
    return () => window.clearInterval(id)
  }, [flush, waiting])

  /** Takes a note: it waits on the device first, then goes as soon as it can. */
  const add = useCallback(
    async (
      payload: LiveNotePayload,
      picture: { caption: string; people: string[]; files: EncodedPicture } | null,
    ) => {
      const id = crypto.randomUUID()
      if (picture) await keepPicture(id, picture.files)
      edit((q) => [
        ...q,
        queuedNote(
          id,
          payload,
          picture ? { caption: picture.caption, people: picture.people } : null,
        ),
      ])
      void flush()
      return id
    },
    [edit, flush],
  )
  const discard = useCallback(
    (id: string) => {
      edit((q) => q.filter((n) => n.id !== id))
      void dropPicture(id)
    },
    [edit],
  )
  const retry = useCallback(
    (id: string) => {
      edit((q) => q.map((n) => (n.id === id ? { ...n, failed: null } : n)))
      void flush()
    },
    [edit, flush],
  )

  const remove = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (note: LiveNote) => {
      if (!navigator.onLine || !same()) throw new Error('unavailable')
      await deleteLiveNote(campaign.id, note.id)
      return note
    },
    onSuccess: (note) => {
      if (!same()) return
      cache.setQueryData<Live>(liveScope(userId, campaign.id), (live) =>
        live ? { ...live, notes: live.notes.filter((n) => n.id !== note.id) } : live,
      )
      void cache.invalidateQueries({ queryKey: liveScope(userId, campaign.id) })
      if (note.kind === 'milestone')
        void cache.invalidateQueries({
          queryKey: chroniclesScope(userId, campaign.id),
          exact: true,
        })
    },
    onError: () => void cache.invalidateQueries({ queryKey: liveScope(userId, campaign.id) }),
  })

  return { queue, stored, sent, add, discard, retry, flush, remove }
}

/** The DM's close of the session into one chapter draft (S8 A); retrying answers the same one. */
export function useCloseSession() {
  const { campaign, userId } = useChronicleAccess()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { sessionId: string; chapterId: string; draft: CloseDraft }) => {
      if (!navigator.onLine) throw new Error('unavailable')
      return closeSession(campaign.id, input.sessionId, input.chapterId, input.draft)
    },
    // The episode, its summary, "La última vez", the album's roll and the notes all move at once.
    onSettled: () =>
      void cache.invalidateQueries({ queryKey: chroniclesScope(userId, campaign.id) }),
  })
}

/**
 * RYT-255 (M3, R1): "Empezar sesión". The answer is written into the live key, so the landing
 * flips to "Sesión abierta" without waiting for a refetch; Players learn of it through the signal.
 * One press carries one request id: a retry never opens a second session.
 */
export function useOpenSession() {
  const { campaign, userId } = useChronicleAccess()
  const { controller } = useAuth()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { requestId: string }) => {
      if (!navigator.onLine) throw new Error('unavailable')
      if (!userId || controller?.getSnapshot().user?.id !== userId) throw new Error('unavailable')
      return openSession(campaign.id, input.requestId)
    },
    onSuccess: ({ live }) => {
      if (controller?.getSnapshot().user?.id !== userId) return
      cache.setQueryData<Live>(liveScope(userId, campaign.id), live)
    },
    onSettled: () => void cache.invalidateQueries({ queryKey: liveScope(userId, campaign.id) }),
  })
}
