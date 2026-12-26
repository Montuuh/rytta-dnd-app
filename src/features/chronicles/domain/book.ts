import { z } from 'zod'
import { pictureSchema, type Picture } from './album'
import { withMinus } from '@/shared/lib/signed'

/** RYT-216: the chronicle's book. Chapters and parts share one running order; a part holds the
 * chapters that follow it until the next part. A chapter body is a ProseMirror document limited to
 * the nodes below, the same list the server checks. */

const authorSchema = z.object({ id: z.uuid(), name: z.string().nullable() }).nullable()
export type BookAuthor = z.infer<typeof authorSchema>

const blockId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{6,40}$/)
  .nullable()
  .optional()

const markSchema = z.object({ type: z.enum(['bold', 'italic']) }).strict()
const textSchema = z
  .object({
    type: z.literal('text'),
    text: z.string().min(1).max(20000),
    marks: z.array(markSchema).max(2).nullable().optional(),
  })
  .strict()
const mentionSchema = z
  .object({ type: z.literal('mention'), attrs: z.object({ id: z.uuid() }).strict() })
  .strict()
const hardBreakSchema = z.object({ type: z.literal('hardBreak') }).strict()
const inlineSchema = z.discriminatedUnion('type', [textSchema, mentionSchema, hardBreakSchema])
export type BookInline = z.infer<typeof inlineSchema>

const paragraphSchema = z
  .object({
    type: z.literal('paragraph'),
    attrs: z.object({ id: blockId }).strict().nullable().optional(),
    content: z.array(inlineSchema).max(4000).nullable().optional(),
  })
  .strict()
const headingSchema = z
  .object({
    type: z.literal('heading'),
    attrs: z.object({ id: blockId, level: z.union([z.literal(2), z.literal(3)]) }).strict(),
    content: z.array(inlineSchema).max(400).nullable().optional(),
  })
  .strict()
const quoteSchema = z
  .object({
    type: z.literal('blockquote'),
    attrs: z.object({ id: blockId }).strict().nullable().optional(),
    content: z.array(paragraphSchema).min(1).max(100),
  })
  .strict()
export const pictureLayouts = ['full', 'beside', 'gallery', 'bleed'] as const
export type PictureLayout = (typeof pictureLayouts)[number]
const pictureBlockSchema = z
  .object({
    type: z.literal('picture'),
    attrs: z
      .object({
        id: blockId,
        layout: z.enum(pictureLayouts),
        pictures: z.array(z.uuid()).min(1).max(3),
        caption: z.string().max(280).nullable().optional(),
        side: z.enum(['start', 'end']).nullable().optional(),
      })
      .strict()
      .refine((a) => (a.layout === 'gallery' ? a.pictures.length >= 2 : a.pictures.length === 1))
      .refine((a) => new Set(a.pictures).size === a.pictures.length),
  })
  .strict()
const asterismSchema = z
  .object({
    type: z.literal('asterism'),
    attrs: z.object({ id: blockId }).strict().nullable().optional(),
  })
  .strict()

/** RYT-217 special blocks. Each keeps its own book form; plots, facts and people are ids. */
const dialogueSchema = z
  .object({
    type: z.literal('dialogue'),
    attrs: z.object({ id: blockId, person: z.uuid().nullable().optional() }).strict(),
    content: z.array(inlineSchema).max(4000).nullable().optional(),
  })
  .strict()
const letterSchema = z
  .object({
    type: z.literal('letter'),
    attrs: z
      .object({
        id: blockId,
        heading: z.string().max(120).nullable().optional(),
        signature: z.string().max(60).nullable().optional(),
      })
      .strict(),
    content: z.array(paragraphSchema).min(1).max(100),
  })
  .strict()
const prophecySchema = z
  .object({
    type: z.literal('prophecy'),
    attrs: z
      .object({ id: blockId, plot: z.uuid(), card: z.string().max(60).nullable().optional() })
      .strict(),
  })
  .strict()
export const dice = [4, 6, 8, 10, 12, 20, 100] as const
export type Die = (typeof dice)[number]
const rollSchema = z
  .object({
    type: z.literal('roll'),
    attrs: z
      .object({
        id: blockId,
        die: z.union(dice.map((d) => z.literal(d)) as [z.ZodLiteral<4>, ...z.ZodLiteral<Die>[]]),
        result: z.number().int().min(-999).max(999),
        natural: z.number().int().min(1).nullable().optional(),
        check: z.string().max(60).nullable().optional(),
        person: z.uuid().nullable().optional(),
      })
      .strict()
      .refine((a) => a.natural == null || a.natural <= a.die),
    content: z.array(inlineSchema).max(1000).nullable().optional(),
  })
  .strict()
const milestoneSchema = z
  .object({
    type: z.literal('milestone'),
    attrs: z.object({ id: blockId, fact: z.uuid() }).strict(),
  })
  .strict()
const chapterThreadsSchema = z
  .object({
    type: z.literal('chapterThreads'),
    attrs: z.object({ id: blockId }).strict().nullable().optional(),
  })
  .strict()
export type BookDialogue = z.infer<typeof dialogueSchema>
export type BookLetter = z.infer<typeof letterSchema>
export type BookProphecy = z.infer<typeof prophecySchema>
export type BookRoll = z.infer<typeof rollSchema>
export type BookMilestone = z.infer<typeof milestoneSchema>
export const bookLetterLimits = { heading: 120, signature: 60, card: 60, check: 60 }

type ListItem = {
  type: 'listItem'
  content: (z.infer<typeof paragraphSchema> | BulletList | OrderedList)[]
}
type BulletList = {
  type: 'bulletList'
  attrs?: { id?: string | null | undefined } | null | undefined
  content: ListItem[]
}
type OrderedList = {
  type: 'orderedList'
  attrs?:
    | { id?: string | null | undefined; start?: number | null | undefined; type?: null | undefined }
    | null
    | undefined
  content: ListItem[]
}
const listItemSchema: z.ZodType<ListItem> = z.lazy(() =>
  z
    .object({
      type: z.literal('listItem'),
      content: z
        .array(z.union([paragraphSchema, bulletListSchema, orderedListSchema]))
        .min(1)
        .max(20)
        .refine((items) => items[0]?.type === 'paragraph'),
    })
    .strict(),
)
const bulletListSchema: z.ZodType<BulletList> = z.lazy(() =>
  z
    .object({
      type: z.literal('bulletList'),
      attrs: z.object({ id: blockId }).strict().nullable().optional(),
      content: z.array(listItemSchema).min(1).max(500),
    })
    .strict(),
)
const orderedListSchema: z.ZodType<OrderedList> = z.lazy(() =>
  z
    .object({
      type: z.literal('orderedList'),
      attrs: z
        .object({
          id: blockId,
          start: z.number().int().min(1).max(9999).nullable().optional(),
          type: z.null().optional(),
        })
        .strict()
        .nullable()
        .optional(),
      content: z.array(listItemSchema).min(1).max(500),
    })
    .strict(),
)
const blockSchema = z.union([
  paragraphSchema,
  headingSchema,
  quoteSchema,
  bulletListSchema,
  orderedListSchema,
  asterismSchema,
  pictureBlockSchema,
  dialogueSchema,
  letterSchema,
  prophecySchema,
  rollSchema,
  milestoneSchema,
  chapterThreadsSchema,
])
export type BookBlock = z.infer<typeof blockSchema>
export type BookParagraph = z.infer<typeof paragraphSchema>
export type BookPictureBlock = z.infer<typeof pictureBlockSchema>
export type BookListItem = ListItem

export const bookDocSchema = z
  .object({
    type: z.literal('doc'),
    content: z.array(blockSchema).max(3000).nullable().optional(),
  })
  .strict()
export type BookDoc = z.infer<typeof bookDocSchema>
export const emptyDoc = (): BookDoc => ({ type: 'doc', content: [] })

/** The byte cap the server applies to a body. */
export const bodyLimit = 300_000
export const bookLimits = { title: 160, summary: 600, part: 120, caption: 280 }
export const bodyBytes = (doc: BookDoc) => new TextEncoder().encode(JSON.stringify(doc)).length

export const chapterSchema = z.object({
  id: z.uuid(),
  position: z.number().int(),
  episode: z.number().int().nullable(),
  title: z.string(),
  summary: z.string(),
  cover: pictureSchema.nullable(),
  /** RYT-258: the body has something to read. An answer from before says nothing: it opens the Libro. */
  written: z.boolean().default(true),
  /** The summary was meant for the table even with Crónicas off for Players (T3); the DM's alone. */
  shared: z.boolean().nullable().default(null),
  revision: z.number().int(),
  writer: authorSchema,
  writer_since: z.string().nullable(),
  writer_seen_at: z.string().nullable(),
  request: z.object({ by: authorSchema, at: z.string() }).nullable(),
  authors: z.array(authorSchema),
  created_at: z.string(),
  updated_at: z.string(),
  updated_by: authorSchema,
})
export type Chapter = z.infer<typeof chapterSchema>

export const partSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  position: z.number().int(),
  revision: z.number().int(),
  updated_at: z.string(),
})
export type Part = z.infer<typeof partSchema>

export const bookSchema = z.object({
  dm: z.boolean(),
  now: z.string(),
  order_revision: z.number().int(),
  parts: z.array(partSchema),
  chapters: z.array(chapterSchema),
})
export type Book = z.infer<typeof bookSchema>

/** The book for the DM previewing as a Player: a DM-only picture is no cover. */
export const playerBook = (book: Book): Book => ({
  ...book,
  dm: false,
  chapters: book.chapters.map((chapter) =>
    chapter.cover?.dm_only ? { ...chapter, cover: null } : chapter,
  ),
})

export const noteColours = ['yellow', 'pink', 'blue', 'green'] as const
export type NoteColour = (typeof noteColours)[number]
/** RYT-217: a note anchored to a top-level block. `place_index` is where that block stood, so a
 * note whose block was deleted still shows near its old place. A DM note reaches the DM only. */
export const bookNoteSchema = z.object({
  id: z.uuid(),
  chapter_id: z.uuid(),
  block_id: z.string(),
  place_index: z.number().int(),
  place: z.enum(['margin', 'page']),
  colour: z.enum(noteColours),
  body: z.string(),
  dm_only: z.boolean(),
  revision: z.number().int(),
  created_by: authorSchema,
  updated_by: authorSchema,
  created_at: z.string(),
  updated_at: z.string(),
})
export type BookNote = z.infer<typeof bookNoteSchema>
export type BookNoteDraft = Pick<
  BookNote,
  'chapter_id' | 'block_id' | 'place_index' | 'place' | 'colour' | 'body' | 'dm_only'
>
export const noteLimits = { margin: 280, page: 2000 }

export const chapterPageSchema = chapterSchema.extend({
  now: z.string(),
  body: bookDocSchema,
  pictures: z.array(pictureSchema),
  notes: z.array(bookNoteSchema).default([]),
  dm_notes: z.array(bookNoteSchema).default([]),
})
export type ChapterPage = z.infer<typeof chapterPageSchema>
export const penAnswerSchema = chapterSchema.extend({ now: z.string() })

export const versionSummarySchema = z.object({
  id: z.number().int(),
  action: z.enum(['write', 'restore']),
  restored_from: z.number().int().nullable(),
  title: z.string(),
  author: authorSchema,
  created_at: z.string(),
  updated_at: z.string(),
  /** D2 A: the DM erased this version; it can no longer be read or restored. */
  redacted: z.boolean().default(false),
})
export type VersionSummary = z.infer<typeof versionSummarySchema>
export const versionSchema = versionSummarySchema.extend({
  episode: z.number().int().nullable(),
  summary: z.string(),
  body: bookDocSchema,
  pictures: z.array(pictureSchema),
})
export type Version = z.infer<typeof versionSchema>

/** What a save sends: the header and the body. */
export type ChapterDraft = {
  episode: number | null
  title: string
  summary: string
  cover_id: string | null
  body: BookDoc
}
export const draftOf = (page: ChapterPage): ChapterDraft => ({
  episode: page.episode,
  title: page.title,
  summary: page.summary,
  cover_id: page.cover?.id ?? null,
  body: page.body,
})
export const sameDraft = (a: ChapterDraft, b: ChapterDraft) =>
  a.episode === b.episode &&
  a.title === b.title &&
  a.summary === b.summary &&
  a.cover_id === b.cover_id &&
  JSON.stringify(a.body) === JSON.stringify(b.body)

export type IndexEntry =
  | { kind: 'part'; part: Part }
  | { kind: 'chapter'; chapter: Chapter; number: number; partId: string | null }

/** The running order with chapter numbers (1, 2, … across the whole book) and their parts. */
export function bookEntries(book: Pick<Book, 'parts' | 'chapters'>): IndexEntry[] {
  const all = [
    ...book.parts.map((part) => ({ position: part.position, id: part.id, part })),
    ...book.chapters.map((chapter) => ({ position: chapter.position, id: chapter.id, chapter })),
  ].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1))
  let number = 0
  let partId: string | null = null
  return all.map((entry) => {
    if ('part' in entry) {
      partId = entry.part.id
      return { kind: 'part', part: entry.part }
    }
    number += 1
    return { kind: 'chapter', chapter: entry.chapter, number, partId }
  })
}

export const entryId = (entry: IndexEntry) =>
  entry.kind === 'part' ? entry.part.id : entry.chapter.id

/** Moves one entry to `index` of the order (before the entry now there) and returns all ids. */
export function moveEntry(entries: IndexEntry[], id: string, index: number): string[] {
  const ids = entries.map(entryId)
  const from = ids.indexOf(id)
  if (from < 0) return ids
  ids.splice(from, 1)
  ids.splice(Math.max(0, Math.min(index > from ? index - 1 : index, ids.length)), 0, id)
  return ids
}

/** The next episode number: one more than the highest a chapter or the chronicle has. */
export function nextEpisode(book: Pick<Book, 'chapters'>, episodes: { number: number }[]) {
  return (
    Math.max(0, ...book.chapters.map((c) => c.episode ?? 0), ...episodes.map((e) => e.number)) + 1
  )
}

const esUnits = [
  '',
  'primero',
  'segundo',
  'tercero',
  'cuarto',
  'quinto',
  'sexto',
  'séptimo',
  'octavo',
  'noveno',
]
const esTens = [
  '',
  'décimo',
  'vigésimo',
  'trigésimo',
  'cuadragésimo',
  'quincuagésimo',
  'sexagésimo',
  'septuagésimo',
  'octogésimo',
  'nonagésimo',
]
const esTeens: Record<number, string> = {
  11: 'undécimo',
  12: 'duodécimo',
  13: 'decimotercero',
  14: 'decimocuarto',
  15: 'decimoquinto',
  16: 'decimosexto',
  17: 'decimoséptimo',
  18: 'decimoctavo',
  19: 'decimonoveno',
}
const enOnes = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
]
const enTens = [
  '',
  '',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
]

/** "séptimo" or "seven": a chapter's number in words, as a book prints it (digits past 99). */
export function chapterWord(number: number, language: string): string {
  if (number < 1 || number > 99 || !Number.isInteger(number)) return String(number)
  if (language.startsWith('es')) {
    if (esTeens[number]) return esTeens[number]
    const tens = Math.floor(number / 10)
    const units = number % 10
    return [esTens[tens], esUnits[units]].filter(Boolean).join(' ')
  }
  if (number < 20) return enOnes[number]!
  const tens = Math.floor(number / 10)
  const units = number % 10
  return units ? `${enTens[tens]}-${enOnes[units]}` : enTens[tens]!
}

export type PenState = {
  /** Who holds the pen, from the viewer's side. */
  holder: 'me' | 'other' | 'none'
  /** The holder has not saved for two minutes: asking takes the pen at once. */
  idle: boolean
  /** The viewer asked; `takeIn` milliseconds until the pen may be taken without an answer. */
  asked: boolean
  takeIn: number
  /** Someone else asked the viewer for the pen. */
  askedBy: BookAuthor
}

export const penWait = 120_000

/** The pen as the viewer sees it. `skew` is the server's clock minus the device's. */
export function penState(chapter: Chapter, me: string, now: number, skew: number): PenState {
  const serverNow = now + skew
  const holder = !chapter.writer ? 'none' : chapter.writer.id === me ? 'me' : 'other'
  const seen = chapter.writer_seen_at ? Date.parse(chapter.writer_seen_at) : 0
  const idle = holder === 'other' && serverNow - seen >= penWait
  const askedAt = chapter.request ? Date.parse(chapter.request.at) : 0
  const asked = holder === 'other' && chapter.request?.by?.id === me
  return {
    holder,
    idle,
    asked,
    takeIn: asked ? Math.max(0, askedAt + penWait - serverNow) : 0,
    askedBy: holder === 'me' && chapter.request ? chapter.request.by : null,
  }
}

const inlineText = (
  content: readonly BookInline[] | null | undefined,
  names: (id: string) => string,
) =>
  (content ?? [])
    .map((node) =>
      node.type === 'text' ? node.text : node.type === 'mention' ? names(node.attrs.id) : '\n',
    )
    .join('')

export type FlatBlock = {
  key: string
  kind: 'paragraph' | 'heading' | 'quote' | 'item' | 'asterism' | 'picture' | 'object'
  text: string
}

/** The blocks of a document as lines of text, for comparing two versions. */
export function flatten(doc: BookDoc, names: (id: string) => string): FlatBlock[] {
  const out: FlatBlock[] = []
  const walk = (block: BookBlock | ListItem, path: string) => {
    const id = 'attrs' in block && block.attrs && 'id' in block.attrs ? block.attrs.id : null
    const key = id ?? path
    switch (block.type) {
      case 'paragraph':
        out.push({ key, kind: 'paragraph', text: inlineText(block.content, names) })
        return
      case 'heading':
        out.push({ key, kind: 'heading', text: inlineText(block.content, names) })
        return
      case 'blockquote':
        block.content.forEach((p, i) =>
          out.push({
            key: p.attrs?.id ?? `${key}.${i}`,
            kind: 'quote',
            text: inlineText(p.content, names),
          }),
        )
        return
      case 'bulletList':
      case 'orderedList':
        block.content.forEach((item, i) => walk(item, `${key}.${i}`))
        return
      case 'listItem':
        block.content.forEach((child, i) => {
          if (child.type === 'paragraph')
            out.push({
              key: child.attrs?.id ?? `${key}.${i}`,
              kind: 'item',
              text: inlineText(child.content, names),
            })
          else walk(child, `${key}.${i}`)
        })
        return
      case 'asterism':
        out.push({ key, kind: 'asterism', text: '⁂' })
        return
      case 'picture':
        out.push({ key, kind: 'picture', text: block.attrs.caption ?? '' })
        return
      case 'dialogue': {
        const who = block.attrs.person ? `${names(block.attrs.person)}: ` : ''
        out.push({ key, kind: 'quote', text: `${who}${inlineText(block.content, names)}` })
        return
      }
      case 'letter':
        if (block.attrs.heading) out.push({ key, kind: 'heading', text: block.attrs.heading })
        block.content.forEach((p, i) =>
          out.push({
            key: p.attrs?.id ?? `${key}.${i}`,
            kind: 'quote',
            text: inlineText(p.content, names),
          }),
        )
        if (block.attrs.signature)
          out.push({ key: `${key}.sign`, kind: 'quote', text: block.attrs.signature })
        return
      case 'roll': {
        const who = block.attrs.person ? `${names(block.attrs.person)} · ` : ''
        const what = block.attrs.check ? `${block.attrs.check} ` : ''
        const stake = inlineText(block.content, names)
        out.push({
          key,
          kind: 'object',
          text: `${who}${what}d${block.attrs.die} = ${withMinus(block.attrs.result)}${stake ? ` — ${stake}` : ''}`,
        })
        return
      }
      case 'prophecy':
        out.push({ key, kind: 'object', text: block.attrs.card ?? '✦' })
        return
      case 'milestone':
      case 'chapterThreads':
        out.push({ key, kind: 'object', text: '✦' })
    }
  }
  ;(doc.content ?? []).forEach((block, i) => walk(block, `b${i}`))
  return out
}

export type DiffPart = { kind: 'same' | 'ins' | 'del'; text: string }
export type DiffBlock = FlatBlock & { change: 'same' | 'ins' | 'del' | 'edit'; parts: DiffPart[] }

/** Words of `before` and `after` aligned by their longest common run (LCS on words). */
export function diffWords(before: string, after: string): DiffPart[] {
  const a = before.split(/(\s+)/).filter(Boolean)
  const b = after.split(/(\s+)/).filter(Boolean)
  // Long paragraphs fall back to replacing the whole text, to keep the table small.
  if (a.length * b.length > 400_000)
    return [
      ...(before ? [{ kind: 'del' as const, text: before }] : []),
      ...(after ? [{ kind: 'ins' as const, text: after }] : []),
    ]
  const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i]![j] =
        a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  const parts: DiffPart[] = []
  const push = (kind: DiffPart['kind'], text: string) => {
    const last = parts[parts.length - 1]
    if (last?.kind === kind) last.text += text
    else parts.push({ kind, text })
  }
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push('same', a[i]!)
      i++
      j++
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) push('del', a[i++]!)
    else push('ins', b[j++]!)
  }
  while (i < a.length) push('del', a[i++]!)
  while (j < b.length) push('ins', b[j++]!)
  return parts
}

/** The page as it is now, with what an older version had marked deleted and what is new marked
 * inserted. Blocks are matched by their id, so a moved paragraph reads as moved, not rewritten. */
export function compareDocs(
  older: BookDoc,
  current: BookDoc,
  names: (id: string) => string,
): DiffBlock[] {
  const before = flatten(older, names)
  const after = flatten(current, names)
  const old = new Map(before.map((block) => [block.key, block]))
  const keep = new Set(after.map((block) => block.key))
  const out: DiffBlock[] = []
  let cursor = 0
  const flushDeleted = (until: number) => {
    for (; cursor < until; cursor++) {
      const gone = before[cursor]!
      if (!keep.has(gone.key))
        out.push({ ...gone, change: 'del', parts: [{ kind: 'del', text: gone.text }] })
    }
  }
  for (const block of after) {
    const was = old.get(block.key)
    if (!was) {
      out.push({ ...block, change: 'ins', parts: [{ kind: 'ins', text: block.text }] })
      continue
    }
    flushDeleted(before.indexOf(was))
    cursor = Math.max(cursor, before.indexOf(was) + 1)
    if (was.text === block.text)
      out.push({ ...block, change: 'same', parts: [{ kind: 'same', text: block.text }] })
    else out.push({ ...block, change: 'edit', parts: diffWords(was.text, block.text) })
  }
  flushDeleted(before.length)
  return out
}

/** Person ids a document names (mentions, speakers, who rolled), and the pictures, plots and
 * facts it shows. */
export function refsOf(doc: BookDoc) {
  const people = new Set<string>()
  const pictures = new Set<string>()
  const plots = new Set<string>()
  const facts = new Set<string>()
  const inline = (content: readonly BookInline[] | null | undefined) =>
    content?.forEach((node) => node.type === 'mention' && people.add(node.attrs.id))
  const walk = (block: BookBlock | ListItem) => {
    switch (block.type) {
      case 'paragraph':
      case 'heading':
        inline(block.content)
        return
      case 'blockquote':
        block.content.forEach((p) => inline(p.content))
        return
      case 'bulletList':
      case 'orderedList':
      case 'listItem':
        block.content.forEach((child) => walk(child as BookBlock | ListItem))
        return
      case 'picture':
        block.attrs.pictures.forEach((id) => pictures.add(id))
        return
      case 'dialogue':
      case 'roll':
        if (block.attrs.person) people.add(block.attrs.person)
        inline(block.content)
        return
      case 'letter':
        block.content.forEach((p) => inline(p.content))
        return
      case 'prophecy':
        plots.add(block.attrs.plot)
        return
      case 'milestone':
        facts.add(block.attrs.fact)
    }
  }
  doc.content?.forEach(walk)
  return { people, pictures, plots, facts }
}

export const pictureMap = (pictures: Picture[]) => new Map(pictures.map((p) => [p.id, p]))

/** A local copy of what the writer typed, kept until the server has it (L2, the local draft). */
export type LocalDraft = ChapterDraft & { revision: number; at: number }
const draftKey = (userId: string, chapterId: string) => `rytta.book.draft.${userId}.${chapterId}`
const localDraftSchema = z.object({
  revision: z.number().int(),
  at: z.number(),
  episode: z.number().int().nullable(),
  title: z.string(),
  summary: z.string(),
  cover_id: z.uuid().nullable(),
  body: bookDocSchema,
})

export function readLocalDraft(userId: string, chapterId: string): LocalDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(userId, chapterId))
    if (!raw) return null
    const parsed = localDraftSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
export function writeLocalDraft(userId: string, chapterId: string, draft: LocalDraft) {
  try {
    localStorage.setItem(draftKey(userId, chapterId), JSON.stringify(draft))
  } catch {
    // A full or blocked storage only loses the local copy; autosave still runs.
  }
}
export function clearLocalDraft(userId: string, chapterId: string) {
  try {
    localStorage.removeItem(draftKey(userId, chapterId))
  } catch {
    // Nothing to clear.
  }
}

/**
 * A local draft worth offering back: newer than the page it started from, and different. A title
 * changed on the server since (the episode renamed, D1 A) stays: the draft takes the server's.
 */
export function draftToRestore(local: LocalDraft | null, page: ChapterPage): LocalDraft | null {
  if (!local) return null
  if (local.revision > page.revision) return null
  const draft = local.revision < page.revision ? { ...local, title: page.title } : local
  return sameDraft(draft, draftOf(page)) ? null : draft
}

export type BookErrorCode =
  'pen' | 'stale' | 'invalid' | 'forbidden' | 'gone' | 'quota' | 'unavailable'
const bookCodes: BookErrorCode[] = [
  'pen',
  'stale',
  'invalid',
  'forbidden',
  'gone',
  'quota',
  'unavailable',
]
/** The code a failed book write carries (the repository throws the code as its message). */
export const bookCode = (error: unknown): BookErrorCode => {
  const message = error instanceof Error ? error.message : ''
  return bookCodes.find((code) => code === message) ?? bookError(message)
}
export function bookError(message: string): BookErrorCode {
  if (/Pen taken/i.test(message)) return 'pen'
  if (/Stale revision/i.test(message)) return 'stale'
  if (/Forbidden|permission denied/i.test(message)) return 'forbidden'
  if (/Quota/i.test(message)) return 'quota'
  if (/Invalid/i.test(message)) return 'invalid'
  if (/Unavailable|not found/i.test(message)) return 'gone'
  return 'unavailable'
}

/** L2 A: a chapter the DM deleted in the last 30 days, which can be put back. */
export const removedChapterSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  episode: z.number().int().nullable(),
  deleted_at: z.string(),
  deleted_by: authorSchema,
})
export type RemovedChapter = z.infer<typeof removedChapterSchema>
