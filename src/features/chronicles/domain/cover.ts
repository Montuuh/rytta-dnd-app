import { z } from 'zod'
import { pictureSchema, type Picture } from './album'
import { bookEntries, nextEpisode, type Book, type BookAuthor, type Chapter } from './book'
import type { Episode } from './chronicle'
import type { Shelf, StepDone } from './shelf'

const authorSchema = z.object({ id: z.uuid(), name: z.string().nullable() }).nullable()

/** RYT-258 (H1): what the cover tells, "La última vez" and the thread of episodes below it. */

// ---------- The first steps (H2, T5) ----------

export const stepNames = ['told', 'met', 'photo'] as const
export type StepName = (typeof stepNames)[number]
export type Step = {
  name: StepName
  /** `next` is the first open one. */
  state: 'done' | 'next' | 'todo'
  by: BookAuthor
  at: string | null
}

/**
 * The three first steps, or null once they leave: all done, or the second episode told (T5), so a
 * table that never uploads a picture is not left with an open line for months.
 */
export function firstSteps(steps: Shelf['steps'], told: number): Step[] | null {
  if (!steps || told >= 2) return null
  // A summary just saved ticks its step before the shelf reloads.
  const done: Record<StepName, StepDone> = {
    ...steps,
    told: steps.told ?? (told > 0 ? { by: null, at: null } : null),
  }
  const next = stepNames.find((name) => !done[name])
  if (!next) return null
  return stepNames.map((name) => ({
    name,
    state: done[name] ? 'done' : name === next ? 'next' : 'todo',
    by: done[name]?.by ?? null,
    at: done[name]?.at ?? null,
  }))
}

// ---------- The last summary ----------

export type Tellable = Pick<Chapter, 'episode' | 'position' | 'summary'>
export const hasSummary = (chapter: Pick<Chapter, 'summary'>) => chapter.summary.trim() !== ''

/**
 * The chapter "La última vez" reads: a summary, of the highest episode, then the furthest in the
 * book. A chapter with no episode counts only when no other has a summary. The server applies the
 * same rule (`private.chronicle_last_told`); `cover.fixture.ts` holds the cases both must pass.
 */
export function lastTold<T extends Tellable>(chapters: readonly T[]): T | null {
  let best: T | null = null
  for (const chapter of chapters) {
    if (!hasSummary(chapter)) continue
    const ahead =
      !best ||
      (chapter.episode ?? -1) > (best.episode ?? -1) ||
      ((chapter.episode ?? -1) === (best.episode ?? -1) && chapter.position > best.position)
    if (ahead) best = chapter
  }
  return best
}

/** For the shelf: how many episodes are told, by a summary or a body, and how many have a body. */
export function bookCounts(book: Pick<Book, 'chapters'>) {
  const told = new Set<number | string>()
  for (const chapter of book.chapters)
    if (hasSummary(chapter) || chapter.written) told.add(chapter.episode ?? chapter.id)
  return { told: told.size, written: book.chapters.filter((chapter) => chapter.written).length }
}

// ---------- The thread ----------

export type ToldEntry = {
  kind: 'chapter'
  id: string
  episode: number | null
  title: string
  summary: string
  cover: Picture | null
  /** The chapter has a body: its knot opens the Libro, not the summary page. */
  written: boolean
  playedOn: string | null
  authors: BookAuthor[]
  revision: number
}
/** An episode the story reached that nobody has told: a hollow knot. */
export type UntoldEntry = {
  kind: 'untold'
  episode: number
  title: string
  playedOn: string | null
}
/** The recap the DM wrote in the journal before summaries lived in the episodes (T1), whole. */
export type RecapEntry = { kind: 'recap'; text: string }
export type CoverEntry = ToldEntry | UntoldEntry | RecapEntry
/** A part of the book, newest first; `id` and `title` are null outside every part. */
export type CoverPart = { id: string | null; title: string | null; entries: CoverEntry[] }
export type CoverPage = {
  last: ToldEntry | RecapEntry | null
  /** The newest episode, when it is still to tell: asked for above "La última vez". */
  pending: UntoldEntry | null
  parts: CoverPart[]
}

/** The journal's recap, and whether it is newer than every told episode (see `coverRecap`). */
export type OldRecap = { text: string; newest: boolean }

/**
 * The cover in the book's running order, newest first and grouped by its parts. Every chapter is
 * either `last` or in one part, whatever its episode; none is left out. The old recap is "La última
 * vez" while no episode has a summary, or while it is the newest text; after that, the last knot.
 */
export function coverPage(
  book: Pick<Book, 'parts' | 'chapters'>,
  episodes: readonly Pick<Episode, 'number' | 'title' | 'played_on'>[],
  oldRecap: OldRecap | null,
): CoverPage {
  const rows = new Map(episodes.map((episode) => [episode.number, episode]))
  type Placed = { entry: ToldEntry | UntoldEntry; part: string | null }
  const order: Placed[] = bookEntries(book).flatMap((entry) =>
    entry.kind === 'part'
      ? []
      : [{ entry: toldEntry(entry.chapter, rows), part: entry.partId } satisfies Placed],
  )
  const inBook = new Set(book.chapters.map((chapter) => chapter.episode))
  const newestInBook = Math.max(0, ...book.chapters.map((chapter) => chapter.episode ?? 0))
  const untold = [...rows.values()]
    .filter((episode) => !inBook.has(episode.number))
    .sort((a, b) => a.number - b.number)
    .map((episode): UntoldEntry => ({
      kind: 'untold',
      episode: episode.number,
      title: episode.title,
      playedOn: episode.played_on,
    }))
  const newest = untold.at(-1)
  const pending = newest && newest.episode > newestInBook ? newest : null
  for (const entry of untold) {
    if (entry === pending) continue
    // After the closest earlier episode, in that one's part; before everything when there is none.
    let after = -1
    let closest = -1
    order.forEach(({ entry: { episode } }, index) => {
      if (episode !== null && episode < entry.episode && episode >= closest) {
        after = index
        closest = episode
      }
    })
    order.splice(after + 1, 0, { entry, part: order[after]?.part ?? null })
  }

  const recap: RecapEntry | null = oldRecap?.text.trim()
    ? { kind: 'recap', text: oldRecap.text }
    : null
  const lastChapter = recap && oldRecap?.newest ? null : lastTold(book.chapters)
  const lastAt = order.findIndex(
    ({ entry }) => entry.kind === 'chapter' && entry.id === lastChapter?.id,
  )
  const told = order[lastAt]?.entry
  const last = told?.kind === 'chapter' ? told : recap

  const titles = new Map(book.parts.map((part) => [part.id, part.title]))
  const parts: CoverPart[] = []
  const push = (entry: CoverEntry, id: string | null) => {
    const open = parts.at(-1)
    if (open && open.id === id) open.entries.push(entry)
    else parts.push({ id, title: id === null ? null : (titles.get(id) ?? null), entries: [entry] })
  }
  for (const { entry, part } of [...order].reverse()) if (entry !== last) push(entry, part)
  if (recap && last !== recap) push(recap, null)
  return { last, pending, parts }
}

const toldEntry = (
  chapter: Chapter,
  rows: ReadonlyMap<number, Pick<Episode, 'played_on'>>,
): ToldEntry => ({
  kind: 'chapter',
  id: chapter.id,
  episode: chapter.episode,
  title: chapter.title,
  summary: chapter.summary,
  // A picture the album lost leaves no gap on the cover.
  cover: chapter.cover?.removed_at ? null : chapter.cover,
  written: chapter.written,
  playedOn: chapter.episode === null ? null : (rows.get(chapter.episode)?.played_on ?? null),
  authors: chapter.authors,
  revision: chapter.revision,
})

/**
 * A chronicle of up to `whole` chapters shows every summary; a longer one those of its `recent`
 * latest earlier ones, and the rest are titles. `first` rows show before folding.
 */
export const threadLimits = { whole: 5, recent: 3, first: 20 }

/**
 * The chapters of the thread that carry their summary and picture under the title. One told by its
 * title alone keeps its place among the recent ones: an older summary does not take it.
 */
export function detailedIn(parts: readonly CoverPart[], chapters: number): ReadonlySet<string> {
  const told = parts.flatMap(({ entries }) =>
    entries.filter((entry): entry is ToldEntry => entry.kind === 'chapter'),
  )
  const near = chapters <= threadLimits.whole ? told : told.slice(0, threadLimits.recent)
  return new Set(near.filter(hasSummary).map((entry) => entry.id))
}

export const threadLength = (parts: readonly CoverPart[]) =>
  parts.reduce((sum, part) => sum + part.entries.length, 0)

/** The newest `limit` entries of the thread, and how many wait behind "Ver los N anteriores". */
export function foldThread(parts: readonly CoverPart[], limit: number) {
  let room = limit
  const shown: CoverPart[] = []
  for (const part of parts) {
    if (room <= 0) break
    shown.push({ ...part, entries: part.entries.slice(0, room) })
    room -= part.entries.length
  }
  return { parts: shown, hidden: Math.max(0, threadLength(parts) - limit) }
}

// ---------- "La última vez" as any screen asks for it ----------

/**
 * What `get_last_summary` answers to any active member: the last told episode, or the journal's
 * recap (T1). With Crónicas off for the reader the last three keys do not come (T3).
 */
export const lastSummarySchema = z
  .object({
    source: z.enum(['episode', 'recap']),
    episode: z.number().int().nullable(),
    title: z.string(),
    summary: z.string(),
    played_on: z.string().nullable(),
    at: z.string().nullable(),
    /** Who first told it; the recap names nobody. */
    author: authorSchema,
    chapter_id: z.uuid().nullable().default(null),
    cover: pictureSchema.nullable().default(null),
    /** The journal's recap, beside an episode's summary: the last knot of the thread. */
    recap: z.string().nullable().default(null),
  })
  .nullable()
export type LastSummary = z.infer<typeof lastSummarySchema>

/**
 * What a Player without Crónicas reads, for the DM looking as one: the server always answers the
 * DM as the DM. It applies `get_last_summary`'s own rule to the chapters marked as shared, else the
 * journal's recap; no chapter id and no picture, which never leave the module.
 */
export function lastOutside(input: {
  /** The DM's own answer: it carries the journal's recap and, when that is newest, its date. */
  last: LastSummary
  chapters: readonly Chapter[]
  episodes: readonly Pick<Episode, 'number' | 'played_on'>[]
}): LastSummary {
  const { last, chapters, episodes } = input
  if (!last) return null
  const alone = { chapter_id: null, cover: null, recap: null }
  const text = last.source === 'recap' ? last.summary : last.recap
  const recap: LastSummary = text
    ? {
        ...alone,
        source: 'recap',
        episode: null,
        title: '',
        summary: text,
        played_on: null,
        at: last.source === 'recap' ? last.at : null,
        author: null,
      }
    : null
  const told = lastTold(chapters.filter((chapter) => chapter.shared === true))
  if (!told) return recap
  // The DM's answer already compared the recap with this chapter, or with a later one.
  const newer =
    last.source === 'recap' &&
    (lastTold(chapters)?.id === told.id ||
      (last.at !== null && Date.parse(last.at) > Date.parse(told.created_at)))
  if (recap && newer) return recap
  return {
    ...alone,
    source: 'episode',
    episode: told.episode,
    title: told.title,
    summary: told.summary,
    played_on: episodes.find((episode) => episode.number === told.episode)?.played_on ?? null,
    at: told.created_at,
    author: told.authors[0] ?? null,
  }
}

/** The recap the cover places, from that answer. */
export const coverRecap = (last: LastSummary | undefined): OldRecap | null =>
  !last
    ? null
    : last.source === 'recap'
      ? { text: last.summary, newest: true }
      : last.recap
        ? { text: last.recap, newest: false }
        : null

// ---------- What the cover draws ----------

export type CoverView =
  | { kind: 'loading' }
  | { kind: 'error' }
  | {
      kind: 'ready'
      /** Everyone who wrote in the book, for the line under its title. */
      authors: BookAuthor[]
      last: ToldEntry | RecapEntry | null
      steps: Step[] | null
      /** The one filled action: the next step while nothing is told. A cover with a story has none. */
      lead: StepName | null
      /** The hollow knot above the thread. */
      pending: UntoldEntry | null
      parts: CoverPart[]
      /** Entries behind "Ver los N anteriores". */
      hidden: number
      /** The chapters drawn with their summary and picture; the others are a title. */
      detailed: ReadonlySet<string>
      /** The episode that telling a new one writes. */
      tell: number
      /** Nothing told and no places yet: the painting takes the room their row would have. */
      tall: boolean
      /** "+" waits until the story has begun: before it, the steps say what to do. */
      add: boolean
    }

/**
 * Every state of the cover, decided once: the screen draws what this returns. `last` is the answer
 * of `get_last_summary`, where the old recap comes from; if it fails the episodes still show.
 */
export function coverView(input: {
  book: Book | 'loading' | 'error'
  last: LastSummary | 'loading' | 'error'
  episodes: readonly Episode[]
  /** From `chronicleShelf`. */
  steps: Step[] | null
  /** How many tabs show, from `chronicleShelf`. */
  places: number
  /** The reader asked for the whole thread. */
  unfolded: boolean
}): CoverView {
  const { book, last, episodes, steps, places, unfolded } = input
  if (book === 'error') return { kind: 'error' }
  if (book === 'loading' || last === 'loading') return { kind: 'loading' }
  const page = coverPage(book, episodes, last === 'error' ? null : coverRecap(last))
  const tell = page.pending?.episode ?? nextEpisode(book, [...episodes])
  // The first step asks for the same episode: one door, not two.
  const asked = steps?.some((step) => step.name === 'told' && step.state !== 'done') ?? false
  const bare = !page.last && !page.pending && page.parts.length === 0
  const untold: UntoldEntry = { kind: 'untold', episode: tell, title: '', playedOn: null }
  const { parts, hidden } = foldThread(page.parts, unfolded ? Infinity : threadLimits.first)
  const authors = new Map<string, BookAuthor>()
  for (const { authors: writers } of book.chapters)
    for (const writer of writers) if (writer) authors.set(writer.id, writer)
  return {
    kind: 'ready',
    authors: [...authors.values()],
    last: page.last,
    steps,
    lead: (!page.last && steps?.find((step) => step.state === 'next')?.name) || null,
    pending: asked ? null : (page.pending ?? (bare && !steps ? untold : null)),
    parts,
    hidden,
    detailed: detailedIn(page.parts, book.chapters.length),
    tell,
    tall: asked && !page.last && places === 0,
    add: !asked,
  }
}

/** The steps that were open and are done now, to say so; a list that left was finished. */
export const tickedSince = (before: Step[] | null, after: Step[] | null): StepName[] =>
  (before ?? [])
    .filter((step) => step.state !== 'done')
    .map((step) => step.name)
    .filter(
      (name) => after === null || after.some((step) => step.name === name && step.state === 'done'),
    )

/**
 * Whether a summary opens with a drawn capital. A browser takes the punctuation before the letter
 * along with it, which suits ¿ ¡ and «; a number would be split and a dash drawn alone.
 */
export const dropCap = (text: string) => /^\s*[¿¡«]?\p{L}/u.test(text)

// ---------- One episode's page ----------

export type EpisodeView =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'missing' }
  | { kind: 'ready'; entry: ToldEntry; told: boolean; touched: BookAuthor[] }

/** The page of one chapter's summary, read from the book's index. */
export function episodeView(
  book: Book | 'loading' | 'error',
  episodes: readonly Episode[],
  chapterId: string,
): EpisodeView {
  if (typeof book === 'string') return { kind: book }
  const chapter = book.chapters.find((c) => c.id === chapterId)
  if (!chapter) return { kind: 'missing' }
  const entry = toldEntry(chapter, new Map(episodes.map((episode) => [episode.number, episode])))
  return {
    kind: 'ready',
    entry,
    told: hasSummary(chapter),
    touched: chapter.authors.slice(1),
  }
}
