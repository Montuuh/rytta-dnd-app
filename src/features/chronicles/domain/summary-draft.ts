import { z } from 'zod'
import { pictureSchema } from './album'
import type { Chapter } from './book'
import { cleanSummary } from './summary'

/** RYT-258 (H7): what the summary's box holds, its copy on this device and who wrote over whom. */

export const summaryTextSchema = z.object({
  title: z.string(),
  summary: z.string(),
  cover: pictureSchema.nullable(),
  /** The box "Los jugadores lo leen…"; null while it is not on screen (T3). */
  share: z.boolean().nullable(),
})
export type SummaryText = z.infer<typeof summaryTextSchema>
/** What the server had when writing began; a null revision is an episode still to create. */
export const summaryBaseSchema = z.object({
  id: z.uuid(),
  revision: z.number().int().nullable(),
  text: summaryTextSchema,
})
export type SummaryBase = z.infer<typeof summaryBaseSchema>
export type SummaryDraftCopy = SummaryBase & { mine: SummaryText; at: number }

/** The title, text and picture are the same, whoever reads them. */
export const sameWords = (a: SummaryText, b: SummaryText) =>
  a.title.trim() === b.title.trim() &&
  cleanSummary(a.summary) === cleanSummary(b.summary) &&
  (a.cover?.id ?? null) === (b.cover?.id ?? null)
export const sameText = (a: SummaryText, b: SummaryText) => sameWords(a, b) && a.share === b.share

/** `boxed`: the share box is on screen. It says what the server has: an unknown share is not one. */
export const textOf = (
  chapter: Pick<Chapter, 'title' | 'summary' | 'cover' | 'shared'>,
  boxed: boolean,
): SummaryText => ({
  title: chapter.title,
  summary: chapter.summary,
  cover: chapter.cover,
  share: boxed ? (chapter.shared ?? false) : null,
})

export const baseOf = (chapter: Chapter, boxed: boolean): SummaryBase => ({
  id: chapter.id,
  revision: chapter.revision,
  text: textOf(chapter, boxed),
})

/** The chapter that tells an episode; of several, the furthest in the book, as the cover reads. */
export const chapterOfEpisode = (chapters: readonly Chapter[], episode: number | null) =>
  episode === null
    ? undefined
    : chapters
        .filter((chapter) => chapter.episode === episode)
        .sort((a, b) => b.position - a.position)[0]

/**
 * "Guardar el mío" over someone else's save: what the writer never touched stays as the other
 * person left it, so a text saved over theirs does not take their picture or title away.
 */
export const mineOver = (
  base: SummaryText,
  mine: SummaryText,
  theirs: SummaryText,
): SummaryText => ({
  title: mine.title.trim() === base.title.trim() ? theirs.title : mine.title,
  summary:
    cleanSummary(mine.summary) === cleanSummary(base.summary) ? theirs.summary : mine.summary,
  cover: (mine.cover?.id ?? null) === (base.cover?.id ?? null) ? theirs.cover : mine.cover,
  share: mine.share === base.share ? theirs.share : mine.share,
})

/**
 * Whether a refused save may go again without asking: nobody changed what is being written (only
 * the chapter's body moved its revision), or the server already has this device's last try, whose
 * answer was lost.
 */
export const mayRepeat = (
  base: SummaryText,
  current: Chapter,
  sent: { me: string; text: SummaryText } | null,
) => {
  const theirs = textOf(current, false)
  return (
    sameWords(theirs, base) ||
    (sent !== null && current.updated_by?.id === sent.me && sameWords(theirs, sent.text))
  )
}

export type Opened = {
  base: SummaryBase
  mine: SummaryText
  /** The time of the copy that came back, to say so. */
  restored: number | null
  /** Someone saved since the copy was made: both texts show before anything is written. */
  clash: boolean
}
/** What the box starts with: what the server has, or this device's copy over it. */
export function openSummary(
  fresh: SummaryBase,
  current: Chapter | undefined,
  copy: SummaryDraftCopy | null,
): Opened {
  const plain = { base: fresh, mine: fresh.text, restored: null, clash: false }
  if (!copy) return plain
  // The box may have come or gone since: the copy only answers for a box that was there.
  const share =
    fresh.text.share === null || copy.mine.share === null || copy.mine.share === copy.text.share
      ? fresh.text.share
      : copy.mine.share
  const mine = { ...copy.mine, share }
  if (sameText(mine, fresh.text)) return plain
  const back = { mine, restored: copy.at }
  // The same id again: a create whose answer was lost is answered, not repeated.
  if (!current) return { ...back, base: { ...fresh, id: copy.id }, clash: false }
  if (copy.revision === current.revision || sameWords(copy.text, fresh.text))
    return { ...back, base: fresh, clash: false }
  return {
    ...back,
    base: { id: copy.id, revision: copy.revision, text: { ...copy.text, share: fresh.text.share } },
    clash: true,
  }
}

// ---------- The copy on this device ----------

/** Under a prefix that signing out forgets, with a warning (`shared/lib/device-data.ts`). */
const copyKey = (scope: DraftScope, name: string) =>
  `rytta.book.summary.${scope.userId}.${scope.campaignId}.${name}`
export type DraftScope = {
  userId: string
  campaignId: string
  chapterId: string | null
  episode: number | null
}
/** A copy made before the episode had a chapter is found again once someone creates one. */
const namesOf = ({ chapterId, episode }: DraftScope) => [
  ...(chapterId ? [chapterId] : []),
  ...(episode === null ? [] : [`e${episode}`]),
]

const copySchema = z.object({
  ...summaryBaseSchema.shape,
  mine: summaryTextSchema,
  at: z.number(),
})

export function readSummaryCopy(scope: DraftScope): SummaryDraftCopy | null {
  try {
    for (const name of namesOf(scope)) {
      const raw = localStorage.getItem(copyKey(scope, name))
      const parsed = raw ? copySchema.safeParse(JSON.parse(raw)) : null
      if (parsed?.success) return parsed.data
    }
  } catch {
    // A blocked or damaged storage holds nothing of ours.
  }
  return null
}

/** Answers whether the device took it: a full or blocked storage does not keep the text. */
export function writeSummaryCopy(scope: DraftScope, copy: SummaryDraftCopy) {
  try {
    const [name] = namesOf(scope)
    if (!name) return false
    localStorage.setItem(copyKey(scope, name), JSON.stringify(copy))
    return true
  } catch {
    return false
  }
}

export function clearSummaryCopy(scope: DraftScope) {
  try {
    for (const name of namesOf(scope)) localStorage.removeItem(copyKey(scope, name))
  } catch {
    // Nothing to clear.
  }
}
