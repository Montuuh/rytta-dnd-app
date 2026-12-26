import { useRef } from 'react'
import { bookCode, type BookErrorCode, type Chapter } from '../domain/book'
import {
  baseOf,
  chapterOfEpisode,
  mayRepeat,
  type SummaryBase,
  type SummaryText,
} from '../domain/summary-draft'
import { useSummaryWrites } from '../summary-api'

const today = () => new Intl.DateTimeFormat('en-CA').format(new Date())

/** Their chapter while writing over one, or the one someone made for this episode meanwhile. */
export const chapterIn = (list: readonly Chapter[], on: SummaryBase, episode: number | null) =>
  list.find((chapter) => chapter.id === on.id) ??
  (on.revision === null ? chapterOfEpisode(list, episode) : undefined)

export type Sent = { chapter: Chapter } | { code: BookErrorCode; base: SummaryBase }

/**
 * Saves an episode's summary. A refusal that hides nothing (only the chapter's body moved, or this
 * device's last answer was lost) goes again alone, once; any other comes back with the book reloaded.
 */
export function useSendSummary({
  me,
  episode,
  newest,
  boxed,
  reload,
}: {
  me: string
  episode: number | null
  /** The newest episode the chronicle knows: only one after it can be dated today. */
  newest: number
  boxed: boolean
  reload: () => Promise<readonly Chapter[] | undefined>
}) {
  const { write } = useSummaryWrites()
  const lastTry = useRef<{ me: string; text: SummaryText } | null>(null)
  return async (
    from: SummaryBase,
    text: SummaryText,
    chapters: readonly Chapter[],
  ): Promise<Sent> => {
    let on = from
    let list = chapters
    for (let again = false; ; again = true) {
      try {
        const known = Math.max(newest, ...list.map((chapter) => chapter.episode ?? 0))
        const chapter = await write.mutateAsync({
          id: on.id,
          revision: on.revision,
          draft: {
            episode:
              on.revision === null ? episode : (chapterIn(list, on, episode)?.episode ?? episode),
            title: text.title,
            summary: text.summary,
            cover_id: text.cover?.id ?? null,
            played_on: episode !== null && episode > known ? today() : null,
            ...(text.share === null ? {} : { share: text.share }),
          },
        })
        return { chapter }
      } catch (error) {
        const code = bookCode(error)
        const sent = lastTry.current
        if (code === 'unavailable') lastTry.current = { me, text }
        if (code === 'gone')
          return { code, base: { ...on, id: crypto.randomUUID(), revision: null } }
        if (code !== 'stale' && code !== 'pen') return { code, base: on }
        const fresh = await reload()
        if (!fresh) return { code: 'unavailable', base: on }
        list = fresh
        const theirs = chapterIn(list, on, episode)
        if (code !== 'stale' || again || !theirs || !mayRepeat(on.text, theirs, sent))
          return { code, base: on }
        on = baseOf(theirs, boxed)
      }
    }
  }
}
