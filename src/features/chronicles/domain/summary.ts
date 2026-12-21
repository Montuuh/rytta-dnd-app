import { bookLimits } from './book'
import { fold } from './chronicle'
import { mentionedIn, plainNote, type LiveNote } from './live'

/** RYT-258 (H7, T7): the summary's one box, its prompts, its 600 characters and its first draft. */

export const summaryLimit = bookLimits.summary
/** Where the count is announced before the limit. */
export const summaryNear = 550

/** The box's three prompts; the first is its placeholder, the others add a line when touched. */
export const summaryPrompts = ['happened', 'met', 'pending'] as const
export type SummaryPrompt = (typeof summaryPrompts)[number]

/** The text a save sends. */
export const cleanSummary = (text: string) => text.replace(/\r\n?/g, '\n').trim()

/**
 * The `share` key of a save (T3), only while its box is on the DM's screen. With Crónicas off for
 * Players a changed title or text stops being shared, so a ticked box is sent with every save, also
 * of a text that was shared before; `false` always unshares, so no box means no key.
 */
export const shareKey = (box: boolean | undefined) => (box === undefined ? {} : { share: box })

/** Characters as the server counts them: an emoji is one, not two. */
export const summaryLength = (text: string) => Array.from(cleanSummary(text)).length

/** The counter: `over` keeps Guardar off, and nothing is ever cut (`excess` says by how much). */
export function summaryCount(text: string) {
  const count = summaryLength(text)
  const level =
    count > summaryLimit
      ? 'over'
      : count === summaryLimit
        ? 'full'
        : count >= summaryNear
          ? 'near'
          : 'ok'
  return { count, level, excess: Math.max(0, count - summaryLimit) } as const
}

/** Whether a prompt's line is already in the text; it is read back, so deleting it offers it again. */
export const promptUsed = (text: string, label: string) =>
  text.split('\n').some((line) => line.trimStart().startsWith(`${label}:`))

/** Adds "A quién conocisteis: " on a line of its own at the end, with the caret after it. */
export function addPrompt(text: string, label: string) {
  const before = text.trimEnd()
  const next = `${before}${before ? '\n' : ''}${label}: `
  return { text: next, caret: next.length }
}

type DraftPerson = { id: string; name: string; aliases: readonly string[]; dm_only: boolean }

const wordOf = (text: string) =>
  ` ${fold(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `

/**
 * The night's shared notes as the draft the DM checks at close (T7): in order, one line each, cut
 * at a whole note. Left out: DM-only notes, notes naming someone hidden or no longer known, by
 * mention or written by hand, and a note longer than the box. Empty when nothing is left.
 */
export function draftFromNotes(
  notes: readonly LiveNote[],
  people: readonly DraftPerson[],
  limit = summaryLimit,
): string {
  const known = new Map(people.map((person) => [person.id, person]))
  const secret = people
    .filter((person) => person.dm_only)
    .flatMap((person) => [person.name, ...person.aliases])
    .map(wordOf)
    .filter((name) => name.trim() !== '')
  const lines: string[] = []
  let used = 0
  for (const note of [...notes].sort((a, b) => Date.parse(a.noted_at) - Date.parse(b.noted_at))) {
    if (note.dm_only || note.picture?.dm_only) continue
    const named = [
      ...mentionedIn(note.body),
      ...(note.person_id ? [note.person_id] : []),
      ...(note.picture?.people ?? []),
    ]
    if (named.some((id) => known.get(id)?.dm_only !== false)) continue
    const line = noteLine(note, (id) => known.get(id)?.name ?? null)
    if (!line || secret.some((name) => wordOf(line).includes(name))) continue
    const size = Array.from(line).length
    if (size > limit) continue
    const total = used + (lines.length ? 1 : 0) + size
    if (total > limit) break
    lines.push(line)
    used = total
  }
  return lines.join('\n')
}

function noteLine(note: LiveNote, name: (id: string) => string | null) {
  const body = plainNote(note.body, name).replace(/\s+/g, ' ').trim()
  const who = note.kind === 'milestone' && note.person_id ? name(note.person_id) : null
  return who && body ? `${who}: ${body}` : body
}
