import { z } from 'zod'
import { config } from '@/shared/lib/config'
import {
  bookDocSchema,
  bookError,
  bookNoteSchema,
  bookSchema,
  chapterPageSchema,
  chapterSchema,
  partSchema,
  penAnswerSchema,
  removedChapterSchema,
  versionSchema,
  versionSummarySchema,
  type BookNoteDraft,
  type ChapterDraft,
} from '../domain/book'

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

const fail = (message: string) => new Error(bookError(message))
const uuid = (value: string) => z.uuid().parse(value)

/** RYT-216: the book's index, parts and chapters in their running order. */
export async function getBook(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_chronicle_book', { target_campaign: uuid(campaignId) })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return bookSchema.parse(data)
}

export async function getChapter(campaignId: string, chapterId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_chronicle_chapter', {
      target_campaign: uuid(campaignId),
      target_chapter: uuid(chapterId),
    })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return chapterPageSchema.parse(data)
}

/** Creates a chapter at the end of the book; the caller holds its pen. */
export async function createChapter(
  campaignId: string,
  chapterId: string,
  input: { episode: number | null; played_on: string | null; title: string },
) {
  const { data, error } = await (
    await client()
  ).rpc('create_chronicle_chapter', {
    target_campaign: uuid(campaignId),
    target_chapter: uuid(chapterId),
    payload: input,
  })
  if (error) throw fail(error.message)
  return chapterSchema.parse(data)
}

export async function saveChapter(
  campaignId: string,
  chapterId: string,
  revision: number,
  draft: ChapterDraft,
) {
  const { data, error } = await (
    await client()
  ).rpc('save_chronicle_chapter', {
    target_campaign: uuid(campaignId),
    target_chapter: uuid(chapterId),
    expected_revision: revision,
    payload: { ...draft, body: bookDocSchema.parse(draft.body) },
  })
  if (error) throw fail(error.message)
  return chapterSchema.parse(data)
}

export type PenAction = 'take' | 'request' | 'release' | 'keep'
export async function setPen(campaignId: string, chapterId: string, action: PenAction) {
  const { data, error } = await (
    await client()
  ).rpc('set_chronicle_pen', {
    target_campaign: uuid(campaignId),
    target_chapter: uuid(chapterId),
    action,
  })
  if (error) throw fail(error.message)
  return penAnswerSchema.parse(data)
}

/** Creates (before `before`, or at the end) or renames a part. */
export async function savePart(
  campaignId: string,
  partId: string,
  revision: number | null,
  input: { title: string; before?: string | null },
) {
  const { data, error } = await (
    await client()
  ).rpc('save_chronicle_part', {
    target_campaign: uuid(campaignId),
    target_part: uuid(partId),
    expected_revision: revision,
    payload: input,
  })
  if (error) throw fail(error.message)
  return partSchema.parse(data)
}

export async function deletePart(campaignId: string, partId: string, revision: number) {
  const { error } = await (
    await client()
  ).rpc('delete_chronicle_part', {
    target_campaign: uuid(campaignId),
    target_part: uuid(partId),
    expected_revision: revision,
  })
  if (error) throw fail(error.message)
}

export async function deleteChapter(campaignId: string, chapterId: string, revision: number) {
  const { error } = await (
    await client()
  ).rpc('delete_chronicle_chapter', {
    target_campaign: uuid(campaignId),
    target_chapter: uuid(chapterId),
    expected_revision: revision,
  })
  if (error) throw fail(error.message)
}

/** Sets the running order: every part and chapter id, once. */
export async function orderBook(campaignId: string, orderRevision: number, ids: string[]) {
  const { data, error } = await (
    await client()
  ).rpc('order_chronicle_book', {
    target_campaign: uuid(campaignId),
    expected_order: orderRevision,
    entries: ids.map(uuid),
  })
  if (error) throw fail(error.message)
  return bookSchema.parse(data)
}

export async function listVersions(campaignId: string, chapterId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('list_chronicle_chapter_versions', {
      target_campaign: uuid(campaignId),
      target_chapter: uuid(chapterId),
    })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return z.array(versionSummarySchema).parse(data)
}

export async function getVersion(
  campaignId: string,
  chapterId: string,
  versionId: number,
  signal: AbortSignal,
) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_chronicle_chapter_version', {
      target_campaign: uuid(campaignId),
      target_chapter: uuid(chapterId),
      target_version: versionId,
    })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return versionSchema.parse(data)
}

export async function restoreVersion(
  campaignId: string,
  chapterId: string,
  versionId: number,
  revision: number,
) {
  const { data, error } = await (
    await client()
  ).rpc('restore_chronicle_chapter_version', {
    target_campaign: uuid(campaignId),
    target_chapter: uuid(chapterId),
    target_version: versionId,
    expected_revision: revision,
  })
  if (error) throw fail(error.message)
  return chapterSchema.parse(data)
}

/** RYT-217: creates or edits a chapter note (idempotent on the id; null revision creates). */
export async function saveNote(
  campaignId: string,
  noteId: string,
  revision: number | null,
  draft: BookNoteDraft,
) {
  const { data, error } = await (
    await client()
  ).rpc('save_chronicle_book_note', {
    target_campaign: uuid(campaignId),
    target_note: uuid(noteId),
    expected_revision: revision,
    payload: draft,
  })
  if (error) throw fail(error.message)
  return bookNoteSchema.parse(data)
}

/** Deletes a note and returns it as it was, so it can be saved again to undo. */
export async function deleteNote(campaignId: string, noteId: string, revision: number) {
  const { data, error } = await (
    await client()
  ).rpc('delete_chronicle_book_note', {
    target_campaign: uuid(campaignId),
    target_note: uuid(noteId),
    expected_revision: revision,
  })
  if (error) throw fail(error.message)
  return bookNoteSchema.parse(data)
}

/** L2 A: the chapters the DM deleted in the last 30 days, newest first (DM only). */
export async function listRemovedChapters(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('list_chronicle_removed_chapters', { target_campaign: uuid(campaignId) })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return z.array(removedChapterSchema).parse(data)
}

/** L2 A: puts a deleted chapter back with its versions and notes (DM only). */
export async function restoreChapter(campaignId: string, chapterId: string) {
  const { error } = await (
    await client()
  ).rpc('restore_chronicle_chapter', {
    target_campaign: uuid(campaignId),
    target_chapter: uuid(chapterId),
  })
  if (error) throw fail(error.message)
}

/** D2 A: the DM erases one version of a chapter; the entry stays and says so. */
export async function redactVersion(campaignId: string, chapterId: string, versionId: number) {
  const { error } = await (
    await client()
  ).rpc('redact_chronicle_chapter_version', {
    target_campaign: uuid(campaignId),
    target_chapter: uuid(chapterId),
    target_version: z.number().int().positive().parse(versionId),
  })
  if (error) throw fail(error.message)
}
