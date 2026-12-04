import { z } from 'zod'
import { pictureSchema } from './album'
import type { BookBlock, BookDoc, BookInline } from './book'

/** RYT-218 (ADR 065): live notes of the open session and the chapter draft they become. */

const authorSchema = z.object({ id: z.uuid(), name: z.string().nullable() }).nullable()

export const liveNoteKinds = ['text', 'milestone', 'picture'] as const
export type LiveNoteKind = (typeof liveNoteKinds)[number]

export const liveNoteSchema = z.object({
  id: z.uuid(),
  session_id: z.uuid(),
  kind: z.enum(liveNoteKinds),
  body: z.string(),
  person_id: z.uuid().nullable(),
  fact_id: z.uuid().nullable(),
  picture: pictureSchema.nullable(),
  dm_only: z.boolean(),
  noted_at: z.string(),
  created_by: authorSchema,
  created_at: z.string(),
})
export type LiveNote = z.infer<typeof liveNoteSchema>

export const liveSessionSchema = z.object({
  id: z.uuid(),
  episode: z.number().int(),
  opened_at: z.string(),
  opened_by: authorSchema,
  closed_at: z.string().nullable(),
  closed_by: authorSchema,
  chapter_id: z.uuid().nullable(),
})
export type LiveSession = z.infer<typeof liveSessionSchema>

export const liveSchema = z.object({
  now: z.string(),
  dm: z.boolean(),
  next_episode: z.number().int(),
  session: liveSessionSchema.nullable(),
  notes: z.array(liveNoteSchema),
})
export type Live = z.infer<typeof liveSchema>

export const sessionNotesSchema = z.object({
  session: liveSessionSchema.nullable(),
  notes: z.array(liveNoteSchema),
})
export type SessionNotes = z.infer<typeof sessionNotesSchema>

export const addedNoteSchema = z.object({
  note: liveNoteSchema.nullable(),
  session: liveSessionSchema,
})

/** What a note sends; it is built once on the device and sent as is, however often. */
export type LiveNotePayload = {
  kind: LiveNoteKind
  body: string
  person_id: string | null
  fact_id: string | null
  picture_id: string | null
  dm_only: boolean
  noted_at: string
}

export const liveLimits = { text: 1000, short: 280, mentions: 20, notes: 250 }

export type LiveErrorCode =
  'closed' | 'stale' | 'forbidden' | 'quota' | 'invalid' | 'gone' | 'unavailable'
export function liveError(message: string): LiveErrorCode {
  if (/Session closed/i.test(message)) return 'closed'
  if (/Stale revision/i.test(message)) return 'stale'
  if (/Forbidden|permission denied/i.test(message)) return 'forbidden'
  if (/Quota/i.test(message)) return 'quota'
  if (/Invalid/i.test(message)) return 'invalid'
  if (/Unavailable|not found/i.test(message)) return 'gone'
  return 'unavailable'
}
const liveCodes: readonly string[] = [
  'closed',
  'stale',
  'forbidden',
  'quota',
  'invalid',
  'gone',
  'unavailable',
]
export const liveCode = (message: string): LiveErrorCode =>
  liveCodes.includes(message) ? (message as LiveErrorCode) : liveError(message)

/** A refusal that a later try will meet again: the note waits as failed until it is discarded. */
export const lastingRefusal = (code: LiveErrorCode) => code !== 'unavailable'

// ---------- Mentions ----------

const tokenPattern = /@\{([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\}/gi

export type NotePiece = { text: string } | { person: string }

/** A stored note body as text and mentioned people, in order. */
export function notePieces(body: string): NotePiece[] {
  const pieces: NotePiece[] = []
  let last = 0
  for (const match of body.matchAll(tokenPattern)) {
    if (match.index > last) pieces.push({ text: body.slice(last, match.index) })
    pieces.push({ person: match[1]!.toLowerCase() })
    last = match.index + match[0].length
  }
  if (last < body.length) pieces.push({ text: body.slice(last) })
  return pieces
}

/** The people a stored body mentions, once each. */
export const mentionedIn = (body: string) => [
  ...new Set(notePieces(body).flatMap((p) => ('person' in p ? [p.person] : []))),
]

/** A body with each mention as the person's name. */
export function plainNote(body: string, name: (id: string) => string | null) {
  return notePieces(body)
    .map((p) => ('person' in p ? (name(p.person) ?? '') : p.text))
    .join('')
}

export type Picked = { id: string; name: string }

/** The written line with each picked "@Name" as its token; the longest names are matched first. */
export function tokenize(written: string, picked: Picked[]) {
  const names = [...picked].sort((a, b) => b.name.length - a.name.length)
  let out = ''
  let i = 0
  while (i < written.length) {
    const hit =
      written[i] === '@' ? names.find((p) => written.startsWith(`@${p.name}`, i)) : undefined
    if (hit) {
      out += `@{${hit.id}}`
      i += hit.name.length + 1
    } else {
      out += written[i]
      i += 1
    }
  }
  return out
}

/** The "@word" being typed at the caret, for the suggestions; null when the caret is not on one. */
export function mentionQuery(written: string, caret: number) {
  const match = /(^|\s)@([^\s@]{0,30})$/.exec(written.slice(0, caret))
  return match ? { start: caret - match[2]!.length - 1, query: match[2]! } : null
}

/** Puts a picked person in place of the "@word" being typed. */
export function pickMention(written: string, caret: number, name: string) {
  const at = mentionQuery(written, caret)
  if (!at) return { text: written, caret }
  const before = `${written.slice(0, at.start)}@${name} `
  return { text: before + written.slice(caret).replace(/^ /, ''), caret: before.length }
}

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** People whose name or an alias starts a word with the query. */
export function suggestPeople<T extends { name: string; aliases: string[]; archived: boolean }>(
  people: T[],
  query: string,
  limit = 6,
) {
  const q = fold(query)
  const hit = (value: string) =>
    fold(value)
      .split(/\s+/)
      .some((word) => word.startsWith(q))
  return people
    .filter((p) => !p.archived && (q === '' || hit(p.name) || p.aliases.some(hit)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, limit)
}

// ---------- Building a note ----------

export type NoteDraft = {
  written: string
  picked: Picked[]
  milestone: boolean
  dmOnly: boolean
  /** A picture taken for the note (its caption is the written line). */
  picture: boolean
}

export type BuiltNote =
  | { ok: true; payload: LiveNotePayload; caption: string; people: string[] }
  | { ok: false; reason: 'empty' | 'person' | 'long' | 'mentions' }

/**
 * A note as the server takes it. A milestone belongs to the first person mentioned and keeps the
 * rest of the line; a picture's line is its caption, with the mentioned people tagged.
 */
export function buildNote(
  draft: NoteDraft,
  ids: { fact: string; picture: string | null },
  now: Date,
): BuiltNote {
  const used = draft.picked.filter((p) => draft.written.includes(`@${p.name}`))
  const tokens = tokenize(draft.written.trim(), used)
  const people = mentionedIn(tokens)
  if (people.length > liveLimits.mentions) return { ok: false, reason: 'mentions' }
  const name = (id: string) => used.find((p) => p.id === id)?.name ?? null
  const base = { fact_id: null, picture_id: null, person_id: null, noted_at: now.toISOString() }
  if (draft.picture && ids.picture) {
    const caption = plainNote(tokens, name).replace(/\s+/g, ' ').trim()
    if (caption.length > liveLimits.short) return { ok: false, reason: 'long' }
    return {
      ok: true,
      payload: { ...base, kind: 'picture', body: caption, picture_id: ids.picture, dm_only: false },
      caption,
      people,
    }
  }
  if (draft.milestone) {
    const person = people[0]
    if (!person) return { ok: false, reason: 'person' }
    // The person the milestone belongs to leaves the line; other mentions read as names.
    const rest = plainNote(tokens.replace(`@{${person}}`, ''), name)
      .replace(/\s+/g, ' ')
      .replace(/^[\s:,.-]+/, '')
      .trim()
    if (!rest) return { ok: false, reason: 'empty' }
    if (rest.length > liveLimits.short) return { ok: false, reason: 'long' }
    return {
      ok: true,
      payload: {
        ...base,
        kind: 'milestone',
        body: rest,
        person_id: person,
        fact_id: ids.fact,
        dm_only: draft.dmOnly,
      },
      caption: '',
      people: [person],
    }
  }
  if (!tokens) return { ok: false, reason: 'empty' }
  if (tokens.length > liveLimits.text) return { ok: false, reason: 'long' }
  return {
    ok: true,
    payload: { ...base, kind: 'text', body: tokens, dm_only: draft.dmOnly },
    caption: '',
    people,
  }
}

// ---------- The prose proposal ----------

export type ProsePart = { kind: 'paragraph' | 'keep'; block: number; text: string }
export const prosePartsSchema = z.object({
  parts: z
    .array(
      z.object({
        kind: z.enum(['paragraph', 'keep']),
        block: z.number().int(),
        text: z.string().max(20000),
      }),
    )
    .min(1)
    .max(3000),
})

const blockIdPattern = /^[A-Za-z0-9_-]{6,40}$/
const newBlockId = () => `p${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`

/** A paragraph's text with its @{id} tokens as mentions of people the reader knows. */
function proseInline(text: string, known: ReadonlySet<string>): BookInline[] {
  const nodes: BookInline[] = []
  for (const piece of notePieces(text.replace(/\s+/g, ' ').trim())) {
    if ('person' in piece) {
      if (known.has(piece.person)) nodes.push({ type: 'mention', attrs: { id: piece.person } })
    } else if (piece.text) {
      const previous = nodes[nodes.length - 1]
      if (previous?.type === 'text') previous.text += piece.text
      else nodes.push({ type: 'text', text: piece.text })
    }
  }
  return nodes
}

/**
 * The chapter a proposal describes: every block the proposal keeps, in its order, and the new
 * paragraphs, each taking the id of the draft paragraph whose place it takes so the DM notes that
 * hang from it stay. Blocks the proposal forgets are put back after the block before them; a
 * paragraph that would repeat a kept block's place gets a new id. Only people the draft mentions
 * may be named.
 */
export function composeProse(source: BookDoc, parts: ProsePart[]): BookDoc {
  const blocks = source.content ?? []
  const known = new Set<string>()
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return
    const record = node as { type?: string; attrs?: { id?: unknown }; content?: unknown[] }
    if (record.type === 'mention' && typeof record.attrs?.id === 'string')
      known.add(record.attrs.id.toLowerCase())
    record.content?.forEach(walk)
  }
  blocks.forEach(walk)

  const used = new Set<string>()
  const placed = new Set<number>()
  const out: BookBlock[] = []
  // The draft block each output block stands for (-1: a paragraph of its own).
  const sources: number[] = []
  for (const part of parts) {
    const at = blocks[part.block]
    if (part.kind === 'keep') {
      if (!at || at.type === 'paragraph' || placed.has(part.block)) continue
      placed.add(part.block)
      out.push(at)
      sources.push(part.block)
      continue
    }
    const content = proseInline(part.text, known)
    if (!content.length) continue
    const sourceId = at?.type === 'paragraph' ? at.attrs?.id : null
    const id =
      sourceId && blockIdPattern.test(sourceId) && !used.has(sourceId) ? sourceId : newBlockId()
    used.add(id)
    out.push({ type: 'paragraph', attrs: { id }, content })
    sources.push(at ? part.block : -1)
  }
  // Blocks the proposal left out (a picture, a milestone) go back after the block before them.
  blocks.forEach((block, index) => {
    if (block.type === 'paragraph' || placed.has(index)) return
    let after = -1
    sources.forEach((source, position) => {
      if (source >= 0 && source < index) after = position
    })
    out.splice(after + 1, 0, block)
    sources.splice(after + 1, 0, index)
    placed.add(index)
  })
  return { type: 'doc', content: out }
}
