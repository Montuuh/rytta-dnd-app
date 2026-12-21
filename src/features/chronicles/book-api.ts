import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { liveChannelUp, livePollInterval } from '@/shared/lib/live-poll'
import { chroniclesScope, dmPollMs, useChronicleAccess } from './api'
import {
  createChapter,
  deleteChapter,
  deleteNote,
  deletePart,
  getBook,
  getChapter,
  getVersion,
  listRemovedChapters,
  listVersions,
  orderBook,
  redactVersion,
  restoreChapter,
  restoreVersion,
  saveChapter,
  saveNote,
  savePart,
  setPen,
  type PenAction,
} from './data/book-repository'
import { chroniclesChannelKey } from './data/repository'
import type {
  Book,
  BookNote,
  BookNoteDraft,
  Chapter,
  ChapterDraft,
  ChapterPage,
} from './domain/book'

/** Under the chronicle's scope: the book's own signal reloads only this subtree. */
export const bookScope = (userId: string, campaignId: string) =>
  [...chroniclesScope(userId, campaignId), 'book'] as const
const chapterKey = (userId: string, campaignId: string, chapterId: string) =>
  [...bookScope(userId, campaignId), 'chapter', chapterId] as const
const versionsKey = (userId: string, campaignId: string, chapterId: string) =>
  [...bookScope(userId, campaignId), 'versions', chapterId] as const

// DM-only changes move no signal, so the DM's other device polls as the cast does.
const live = (campaignId: string, dm = false) => ({
  refetchInterval: () =>
    dm ? dmPollMs : livePollInterval(liveChannelUp(chroniclesChannelKey(campaignId)), 30_000),
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  retry: 1,
})

/** RYT-216: the book's index, live while Crónicas is open. */
export function useBook(enabled = true) {
  const { campaign, userId, open } = useChronicleAccess()
  return useQuery({
    queryKey: bookScope(userId, campaign.id),
    queryFn: ({ signal }) => getBook(campaign.id, signal),
    enabled: open && enabled,
    ...live(campaign.id, campaign.role === 'dm'),
  })
}

/** L2 A: the chapters the DM deleted in the last 30 days (DM only). */
export function useRemovedChapters(enabled: boolean) {
  const { campaign, userId, open } = useChronicleAccess()
  return useQuery({
    queryKey: [...bookScope(userId, campaign.id), 'removed'],
    queryFn: ({ signal }) => listRemovedChapters(campaign.id, signal),
    enabled: open && enabled && campaign.role === 'dm',
    retry: 1,
  })
}

/** One chapter with its body. While the viewer writes, the live reload leaves the page alone. */
export function useChapter(chapterId: string | null, writing: boolean) {
  const { campaign, userId, open } = useChronicleAccess()
  return useQuery({
    queryKey: chapterKey(userId, campaign.id, chapterId ?? ''),
    queryFn: ({ signal }) => getChapter(campaign.id, chapterId!, signal),
    enabled: open && chapterId !== null,
    ...live(campaign.id, campaign.role === 'dm'),
    refetchInterval: writing ? false : live(campaign.id, campaign.role === 'dm').refetchInterval,
    refetchOnWindowFocus: !writing,
  })
}

/** RYT-218: the page as the cache holds it right now, for a request made after a save. */
export function useChapterSnapshot(chapterId: string) {
  const { campaign, userId } = useChronicleAccess()
  const cache = useQueryClient()
  return () => cache.getQueryData<ChapterPage>(chapterKey(userId, campaign.id, chapterId))
}

export function useVersions(chapterId: string | null) {
  const { campaign, userId, open } = useChronicleAccess()
  return useQuery({
    queryKey: versionsKey(userId, campaign.id, chapterId ?? ''),
    queryFn: ({ signal }) => listVersions(campaign.id, chapterId!, signal),
    enabled: open && chapterId !== null,
    retry: 1,
  })
}

export function useVersion(chapterId: string | null, versionId: number | null) {
  const { campaign, userId, open } = useChronicleAccess()
  return useQuery({
    queryKey: [...versionsKey(userId, campaign.id, chapterId ?? ''), versionId ?? 0],
    queryFn: ({ signal }) => getVersion(campaign.id, chapterId!, versionId!, signal),
    enabled: open && chapterId !== null && versionId !== null,
    staleTime: Infinity,
    retry: 1,
  })
}

/** Every write of the book. Each answer updates its chapter in the index and page caches. */
export function useBookWrites() {
  const { campaign, userId } = useChronicleAccess()
  const { controller } = useAuth()
  const cache = useQueryClient()
  const scope = bookScope(userId, campaign.id)
  const same = () => !!userId && controller?.getSnapshot().user?.id === userId
  const check = () => {
    if (!navigator.onLine || !same()) throw new Error('unavailable')
  }
  const putChapter = (chapter: Chapter, now?: string) => {
    if (!same()) return
    cache.setQueryData<Book>(scope, (book) =>
      book
        ? {
            ...book,
            now: now ?? book.now,
            chapters: book.chapters.some((c) => c.id === chapter.id)
              ? book.chapters.map((c) => (c.id === chapter.id ? chapter : c))
              : [...book.chapters, chapter],
          }
        : book,
    )
    cache.setQueryData<ChapterPage>(chapterKey(userId, campaign.id, chapter.id), (page) =>
      page ? { ...page, ...chapter, now: now ?? page.now } : page,
    )
  }
  const reloadIndex = () => cache.invalidateQueries({ queryKey: scope, exact: true })
  const options = { retry: false, networkMode: 'always' } as const

  const create = useMutation({
    ...options,
    mutationFn: async (input: {
      id: string
      episode: number | null
      played_on: string | null
      title: string
    }) => {
      check()
      return createChapter(campaign.id, input.id, input)
    },
    onSuccess: (chapter) => {
      putChapter(chapter)
      void reloadIndex()
    },
    onError: () => void reloadIndex(),
  })
  const save = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number; draft: ChapterDraft }) => {
      check()
      return {
        chapter: await saveChapter(campaign.id, input.id, input.revision, input.draft),
        input,
      }
    },
    onSuccess: ({ chapter, input }) => {
      if (!same()) return
      putChapter(chapter)
      cache.setQueryData<ChapterPage>(chapterKey(userId, campaign.id, chapter.id), (page) =>
        page ? { ...page, body: input.draft.body } : page,
      )
      void cache.invalidateQueries({ queryKey: versionsKey(userId, campaign.id, chapter.id) })
    },
  })
  const pen = useMutation({
    ...options,
    mutationFn: async (input: { id: string; action: PenAction }) => {
      check()
      return setPen(campaign.id, input.id, input.action)
    },
    onSuccess: (answer) => putChapter(answer, answer.now),
    onError: (_error, input) =>
      void cache.invalidateQueries({ queryKey: chapterKey(userId, campaign.id, input.id) }),
  })
  const part = useMutation({
    ...options,
    mutationFn: async (input: {
      id: string
      revision: number | null
      title: string
      before?: string | null
    }) => {
      check()
      return savePart(campaign.id, input.id, input.revision, {
        title: input.title,
        before: input.before ?? null,
      })
    },
    onSettled: () => void reloadIndex(),
  })
  const removePart = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number }) => {
      check()
      await deletePart(campaign.id, input.id, input.revision)
    },
    onSettled: () => void reloadIndex(),
  })
  const removeChapter = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number }) => {
      check()
      await deleteChapter(campaign.id, input.id, input.revision)
    },
    onSettled: () => void cache.invalidateQueries({ queryKey: [...scope, 'removed'] }),
    onSuccess: () => void reloadIndex(),
    onError: () => void reloadIndex(),
  })
  // L2 A: a deleted chapter comes back from the removed list, or from the notice's Undo.
  const restoreRemoved = useMutation({
    ...options,
    mutationFn: async (input: { id: string }) => {
      check()
      await restoreChapter(campaign.id, input.id)
    },
    onSettled: async () => {
      if (!same()) return
      await cache.invalidateQueries({ queryKey: [...scope, 'removed'] })
      void reloadIndex()
    },
  })
  // D2 A: the DM erases one version of a chapter.
  const redact = useMutation({
    ...options,
    mutationFn: async (input: { id: string; version: number }) => {
      check()
      await redactVersion(campaign.id, input.id, input.version)
    },
    onSettled: (_answer, _error, input) =>
      void cache.invalidateQueries({ queryKey: versionsKey(userId, campaign.id, input.id) }),
  })
  const order = useMutation({
    ...options,
    mutationFn: async (input: { revision: number; ids: string[] }) => {
      check()
      return orderBook(campaign.id, input.revision, input.ids)
    },
    onMutate: (input) => {
      // The index moves at once; a refused order reloads it.
      cache.setQueryData<Book>(scope, (book) => {
        if (!book) return book
        const at = new Map(input.ids.map((id, i) => [id, i + 1]))
        return {
          ...book,
          parts: book.parts.map((p) => ({ ...p, position: at.get(p.id) ?? p.position })),
          chapters: book.chapters.map((c) => ({ ...c, position: at.get(c.id) ?? c.position })),
        }
      })
    },
    onSuccess: (book) => {
      if (same()) cache.setQueryData<Book>(scope, book)
    },
    onError: () => void reloadIndex(),
  })
  const restore = useMutation({
    ...options,
    mutationFn: async (input: { id: string; version: number; revision: number }) => {
      check()
      return restoreVersion(campaign.id, input.id, input.version, input.revision)
    },
    onSettled: async (_chapter, _error, input) => {
      if (!same()) return
      await cache.invalidateQueries({ queryKey: chapterKey(userId, campaign.id, input.id) })
      await cache.invalidateQueries({ queryKey: versionsKey(userId, campaign.id, input.id) })
      void reloadIndex()
    },
  })
  // RYT-217: notes need no pen. Each answer replaces the note in its chapter page; a refused write
  // reloads the page.
  // A shared note the DM hides comes back with a new id: `was` drops the old one.
  const putNote = (note: BookNote, gone = false, was = note.id) => {
    if (!same()) return
    cache.setQueryData<ChapterPage>(chapterKey(userId, campaign.id, note.chapter_id), (page) => {
      if (!page) return page
      const without = (list: BookNote[]) => list.filter((n) => n.id !== note.id && n.id !== was)
      const notes = without(page.notes)
      const dmNotes = without(page.dm_notes)
      if (gone) return { ...page, notes, dm_notes: dmNotes }
      return note.dm_only
        ? { ...page, notes, dm_notes: [...dmNotes, note] }
        : { ...page, notes: [...notes, note], dm_notes: dmNotes }
    })
  }
  const note = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: BookNoteDraft }) => {
      check()
      return saveNote(campaign.id, input.id, input.revision, input.draft)
    },
    onSuccess: (saved, input) => putNote(saved, false, input.id),
    onError: (_error, input) =>
      void cache.invalidateQueries({
        queryKey: chapterKey(userId, campaign.id, input.draft.chapter_id),
      }),
  })
  const removeNote = useMutation({
    ...options,
    mutationFn: async (input: { note: BookNote }) => {
      check()
      return deleteNote(campaign.id, input.note.id, input.note.revision)
    },
    onSuccess: (gone) => putNote(gone, true),
    onError: (_error, input) =>
      void cache.invalidateQueries({
        queryKey: chapterKey(userId, campaign.id, input.note.chapter_id),
      }),
  })
  return {
    create,
    save,
    pen,
    part,
    removePart,
    removeChapter,
    restoreRemoved,
    redact,
    order,
    restore,
    note,
    removeNote,
  }
}
