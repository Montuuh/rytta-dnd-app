import { z } from 'zod'
import type { PaperKind, ShowContent } from './shows'

/**
 * What the DM is writing. The text is the same whatever the paper; each paper remembers the rest of
 * its fields.
 */
export type ShowDraft = {
  paper: PaperKind
  body: string
  letter: { greeting: string; signature: string }
  poster: { title: string; who: string; reward: string; reward_for: string; signature: string }
}

export const emptyDraft = (posterTitle: string): ShowDraft => ({
  paper: 'letter',
  body: '',
  letter: { greeting: '', signature: '' },
  poster: { title: posterTitle, who: '', reward: '', reward_for: '', signature: '' },
})

const field = z.string().catch('')
/** Each field is read by itself: one that a former version kept otherwise loses only itself. */
const draftSchema = z.object({
  paper: z.enum(['letter', 'note', 'poster']).catch('letter'),
  body: field,
  letter: z.object({ greeting: field, signature: field }).catch({ greeting: '', signature: '' }),
  poster: z
    .object({ title: field, who: field, reward: field, reward_for: field, signature: field })
    .nullable()
    .catch(null),
})

export function readDraft(kept: string | null, posterTitle: string): ShowDraft {
  const empty = emptyDraft(posterTitle)
  if (kept === null) return empty
  try {
    const read = draftSchema.safeParse(JSON.parse(kept))
    return read.success ? { ...read.data, poster: read.data.poster ?? empty.poster } : empty
  } catch {
    return empty
  }
}

/** Nothing of the DM's own: there is nothing to keep. */
export const untouched = (draft: ShowDraft, posterTitle: string) => {
  const { title, ...poster } = draft.poster
  return (
    [draft.body, ...Object.values(draft.letter), ...Object.values(poster)].every(
      (value) => value.trim() === '',
    ) && title.trim() === posterTitle
  )
}

export function contentOf(draft: ShowDraft): Extract<ShowContent, { kind: PaperKind }> {
  const { body } = draft
  if (draft.paper === 'letter') return { kind: 'letter', body, ...draft.letter }
  if (draft.paper === 'note') return { kind: 'note', body }
  return { kind: 'poster', body, ...draft.poster }
}
