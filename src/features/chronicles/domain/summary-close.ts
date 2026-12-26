import { nextEpisode, type Book, type BookAuthor, type Chapter } from './book'
import type { Episode } from './chronicle'
import type { LiveSession } from './live'
import { cleanSummary } from './summary'
import {
  baseOf,
  chapterOfEpisode,
  mayRepeat,
  mineOver,
  sameWords,
  textOf,
  type SummaryBase,
  type SummaryText,
} from './summary-draft'

/** RYT-258 (H5, T2 to T4, T7): what the session's close starts with, writes and never writes over. */

/** A chapter made this long ago is still tonight's episode, told before the session closed. */
export const tonightMs = 18 * 3_600_000

/**
 * The episode a close proposes: the open session's; else the one told tonight; else the newest one
 * nobody has told, as the cover asks for it; else the next.
 */
export function closeEpisode(input: {
  session: Pick<LiveSession, 'episode'> | null
  book: Pick<Book, 'chapters' | 'now'>
  episodes: readonly Pick<Episode, 'number'>[]
}): number {
  const { session, book, episodes } = input
  if (session) return session.episode
  const last = [...book.chapters]
    .filter((chapter) => chapter.episode !== null)
    .sort((a, b) => b.episode! - a.episode! || b.position - a.position)[0]
  const newest = Math.max(0, ...episodes.map((episode) => episode.number))
  if (newest > (last?.episode ?? 0)) return newest
  if (last && Date.parse(book.now) - Date.parse(last.created_at) < tonightMs) return last.episode!
  return nextEpisode(book, [...episodes])
}

/** With an open session, the one chapter its notes could go into; `made` asks who made it. */
export function foldable(chapters: readonly Chapter[], episode: number): Chapter | undefined {
  const told = chapters.filter((chapter) => chapter.episode === episode)
  return told.length === 1 && !told[0]!.written ? told[0] : undefined
}

/**
 * The chapter a close writes in, by the server's rule. With an open session it is the episode's
 * only chapter while it has no body and no other session made it; otherwise the close makes a new
 * one. Without a session it is the summary of the episode, as in the editor.
 */
export function closeTarget(input: {
  chapters: readonly Chapter[]
  episode: number
  live: boolean
  /** Another session's close made the `foldable` chapter. */
  made: boolean
}): Chapter | undefined {
  const { chapters, episode, live, made } = input
  if (!live) return chapterOfEpisode(chapters, episode)
  return made ? undefined : foldable(chapters, episode)
}

export type CloseStart = {
  base: SummaryBase
  mine: SummaryText
  /** Who already told it, when someone did. */
  teller: BookAuthor
  told: boolean
}
/** The box as the step opens: their text when someone told it first, else the night's notes (T7). */
export function closeStart(input: {
  target: Chapter | undefined
  /** The id a new chapter would take, the same in every retry. */
  id: string
  /** The episode's title in the chronicle, before it has a chapter. */
  title: string
  /** The share box is on screen; it starts ticked for a text nobody has written yet (T3). */
  boxed: boolean
  draft: string
}): CloseStart {
  const { target, id, title, boxed, draft } = input
  const base: SummaryBase = target
    ? baseOf(target, boxed)
    : {
        id,
        revision: null,
        text: { title, summary: '', cover: null, share: boxed ? false : null },
      }
  if (target && cleanSummary(target.summary) !== '')
    return { base, mine: base.text, teller: target.authors[0] ?? null, told: true }
  return {
    base,
    mine: { ...base.text, summary: draft, share: boxed ? true : null },
    teller: null,
    told: false,
  }
}

/** Nothing to write without a session: an empty box, or their text as it was. */
export const nothingToTell = (text: SummaryText, target: Chapter | undefined) =>
  target
    ? sameWords(text, textOf(target, false)) &&
      (text.share === null || text.share === (target.shared ?? false) || !target.summary.trim())
    : cleanSummary(text.summary) === ''

/**
 * Whether the chapter a close answers holds what was sent; a retry answers the first try's. An
 * empty title or summary is never written over theirs, so it says nothing.
 */
export const savedAsSent = (
  sent: SummaryText,
  chapter: Pick<Chapter, 'title' | 'summary'>,
): boolean =>
  (cleanSummary(sent.summary) === '' ||
    cleanSummary(sent.summary) === cleanSummary(chapter.summary)) &&
  (sent.title.trim() === '' || sent.title.trim() === chapter.title.trim())

/**
 * What a close does with the text of the box. `clash` shows both: someone saved something else
 * since the box opened, or is writing now and this would change their words.
 */
export function closeVerdict(input: {
  base: SummaryText
  mine: SummaryText
  target: Chapter | undefined
  /** Someone else holds the target's pen and wrote less than two minutes ago. */
  held: boolean
  sent: { me: string; text: SummaryText } | null
}): { to: 'send'; text: SummaryText } | { to: 'clash' } {
  const { base, mine, target, held, sent } = input
  if (!target) return { to: 'send', text: mine }
  const theirs = textOf(target, mine.share !== null)
  const text = mineOver(base, mine, theirs)
  if (sameWords(text, theirs)) return { to: 'send', text }
  return !held && mayRepeat(base, target, sent) ? { to: 'send', text } : { to: 'clash' }
}
