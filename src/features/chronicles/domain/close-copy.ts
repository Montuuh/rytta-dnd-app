import { z } from 'zod'
import { liveSessionSchema, type LiveSession } from './live'
import { summaryBaseSchema, summaryTextSchema } from './summary-draft'

/**
 * RYT-258: the whole close as it was being written (the journal's steps and the episode's), kept on
 * this device until it is saved. Leaving, a closed tab or a failure never costs the DM their text.
 */

const chapterStepSchema = z.object({
  /** The session that was open when the step began: a retried close asks for the same one. */
  session: liveSessionSchema.nullable(),
  /** The new chapter's id, the same in every retry. */
  chapterId: z.uuid(),
  episode: z.number().int(),
  /** What the DM wrote, over what the box showed then; null while nobody touched it. */
  typed: z.object({ base: summaryBaseSchema, text: summaryTextSchema }).nullable(),
  skip: z.array(z.uuid()),
  /** It comes from the device: the session it was written in may have closed since. */
  back: z.literal(true).optional(),
})
/** What the last step remembers while the DM goes back and forth in the close. */
export type ChapterStepDraft = z.infer<typeof chapterStepSchema>

const journalSchema = z.object({
  encounterId: z.string(),
  pendingReward: z.string(),
  privateNote: z.string(),
  nextScene: z.string(),
})
export type CloseJournal = z.infer<typeof journalSchema>

const copySchema = z.object({
  at: z.number(),
  step: z.number().int().min(0).max(3),
  /** What the server had when the close began; saving over a later one is refused, not silent. */
  base: journalSchema.extend({ revision: z.number().int() }),
  journal: journalSchema,
  journalSaved: z.boolean(),
  chapter: chapterStepSchema.nullable(),
})
export type CloseCopy = z.infer<typeof copySchema>

export const sameJournal = (a: CloseJournal, b: CloseJournal) =>
  a.encounterId === b.encounterId &&
  a.pendingReward.trim() === b.pendingReward.trim() &&
  a.privateNote.trim() === b.privateNote.trim() &&
  a.nextScene.trim() === b.nextScene.trim()

/** Whether leaving now would leave something behind. */
export const closeUnsaved = (close: Omit<CloseCopy, 'at' | 'step'>) =>
  (!close.journalSaved && !sameJournal(close.journal, close.base)) || Boolean(close.chapter?.typed)

/**
 * The journal's steps as they come back. Untouched, they follow what the server has now, so a
 * summary kept here is never refused for a journal the DM did not write; touched, they stay over
 * what they were written on, and the save says when that moved.
 */
export const resumeJournal = (
  copy: CloseCopy | null,
  fresh: CloseCopy['base'],
): Pick<CloseCopy, 'base' | 'journal' | 'journalSaved'> =>
  copy && (copy.journalSaved || !sameJournal(copy.journal, copy.base))
    ? { base: copy.base, journal: copy.journal, journalSaved: copy.journalSaved }
    : { base: fresh, journal: fresh, journalSaved: false }

/**
 * The last step as it comes back from the device. In the same session it goes on as it was; when
 * that session closed or another one opened, the text stays and meets whatever the episode says now.
 */
export function resumeStep(
  draft: ChapterStepDraft,
  session: LiveSession | null,
  id: string,
): ChapterStepDraft {
  const { back: _back, ...step } = draft
  if ((draft.session?.id ?? null) === (session?.id ?? null)) return step
  return {
    ...step,
    session,
    chapterId: id,
    skip: [],
    typed: step.typed && {
      base: {
        id,
        revision: null,
        text: {
          title: '',
          summary: '',
          cover: null,
          share: step.typed.text.share === null ? null : false,
        },
      },
      text: { ...step.typed.text, cover: null },
    },
  }
}

// ---------- The copy on this device ----------

/** Under a prefix that signing out forgets, with a warning (`shared/lib/device-data.ts`). */
const key = (userId: string, campaignId: string) => `rytta.session.close.${userId}.${campaignId}`

export function readCloseCopy(userId: string, campaignId: string): CloseCopy | null {
  try {
    const raw = localStorage.getItem(key(userId, campaignId))
    const parsed = raw ? copySchema.safeParse(JSON.parse(raw)) : null
    if (!parsed?.success) return null
    const { chapter, ...copy } = parsed.data
    return { ...copy, chapter: chapter && { ...chapter, back: true } }
  } catch {
    return null
  }
}

/** Answers whether the device took it: a full or blocked storage does not keep the text. */
export function writeCloseCopy(userId: string, campaignId: string, copy: CloseCopy) {
  try {
    localStorage.setItem(key(userId, campaignId), JSON.stringify(copy))
    return true
  } catch {
    return false
  }
}

export function clearCloseCopy(userId: string, campaignId: string) {
  try {
    localStorage.removeItem(key(userId, campaignId))
  } catch {
    // Nothing to clear.
  }
}
