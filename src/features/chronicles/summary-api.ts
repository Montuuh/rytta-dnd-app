import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { chroniclesScope, useChronicleAccess } from './api'
import { bookScope } from './book-api'
import {
  getLastSummary,
  openPlace,
  writeSummary,
  type SummaryDraft,
} from './data/summary-repository'
import type { Book } from './domain/book'
import type { Chronicle } from './domain/chronicle'
import type { Place } from './domain/shelf'

/** Under the chronicle's scope, so saving a summary refreshes "La última vez" wherever it shows. */
export const lastSummaryKey = (userId: string, campaignId: string) =>
  [...chroniclesScope(userId, campaignId), 'last'] as const

/**
 * RYT-258 (H9): the last summary, read on each visit and on focus. It does not ask for Crónicas to
 * be on: with the module off the server answers only what was shared with the table (T3).
 */
export function useLastSummary(enabled = true) {
  const { campaign, userId } = useChronicleAccess()
  return useQuery({
    queryKey: lastSummaryKey(userId, campaign.id),
    queryFn: ({ signal }) => getLastSummary(campaign.id, signal),
    enabled: enabled && userId !== '',
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: 1,
  })
}

/** Writing a summary (H7) and opening a place from "+" (H3). */
export function useSummaryWrites() {
  const { campaign, userId } = useChronicleAccess()
  const { controller } = useAuth()
  const cache = useQueryClient()
  const scope = chroniclesScope(userId, campaign.id)
  const same = () => !!userId && controller?.getSnapshot().user?.id === userId
  const check = () => {
    if (!navigator.onLine || !same()) throw new Error('unavailable')
  }
  const options = { retry: false, networkMode: 'always' } as const

  /** The error's message is a `BookErrorCode`; `stale` and `pen` leave the text with the writer. */
  const write = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: SummaryDraft }) => {
      check()
      return writeSummary(campaign.id, input.id, input.revision, input.draft)
    },
    onSuccess: (chapter) => {
      if (!same()) return
      cache.setQueryData<Book>(bookScope(userId, campaign.id), (book) =>
        book
          ? {
              ...book,
              chapters: book.chapters.some((c) => c.id === chapter.id)
                ? book.chapters.map((c) => (c.id === chapter.id ? chapter : c))
                : [...book.chapters, chapter],
            }
          : book,
      )
    },
    // The episodes, the first steps, the Libro and "La última vez" all read what was saved; after a
    // refusal the reload brings the other person's text.
    onSettled: () => {
      if (same()) void cache.invalidateQueries({ queryKey: scope })
    },
  })

  /** A failure changes nothing on screen: the place still opens, it only is not recorded. */
  const place = useMutation({
    ...options,
    mutationFn: async (input: Place) => {
      check()
      return openPlace(campaign.id, input)
    },
    onSuccess: (shelf) => {
      if (!same()) return
      cache.setQueryData<Chronicle>(scope, (chronicle) =>
        chronicle ? { ...chronicle, shelf } : chronicle,
      )
    },
  })
  return { write, place }
}
