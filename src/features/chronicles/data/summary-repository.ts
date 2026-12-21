import { z } from 'zod'
import { config } from '@/shared/lib/config'
import { bookError, chapterSchema } from '../domain/book'
import { lastSummarySchema } from '../domain/cover'
import { shelfSchema, type Place } from '../domain/shelf'
import { cleanSummary, shareKey } from '../domain/summary'

/** RYT-258: an episode's summary, "La última vez" and the places a table opens. */

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

const fail = (message: string) => new Error(bookError(message))
const uuid = (value: string) => z.uuid().parse(value)

/** "La última vez" as the reader may read it, or null; any active member asks, whatever the modules. */
export async function getLastSummary(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_last_summary', { target_campaign: uuid(campaignId) })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return lastSummarySchema.parse(data)
}

export type SummaryDraft = {
  episode: number | null
  title: string
  summary: string
  cover_id: string | null
  /** Dates the episode when saving creates it; it changes no date the chronicle has. */
  played_on: string | null
  /** The box "Los jugadores lo leen…", only while it is on screen: see `shareKey`. */
  share?: boolean
}

/**
 * Writes the summary, title and picture of an episode without sending or changing its body. A null
 * revision creates the chapter; `stale` answers a moved revision or an episode that already has
 * one, and `pen` someone writing. Repeating a create that was already saved answers its chapter.
 */
export async function writeSummary(
  campaignId: string,
  chapterId: string,
  revision: number | null,
  { share, ...draft }: SummaryDraft,
) {
  const { data, error } = await (
    await client()
  ).rpc('write_chronicle_summary', {
    target_campaign: uuid(campaignId),
    target_chapter: uuid(chapterId),
    expected_revision: revision,
    payload: {
      ...draft,
      title: draft.title.trim(),
      summary: cleanSummary(draft.summary),
      ...shareKey(share),
    },
  })
  if (error) throw fail(error.message)
  return chapterSchema.parse(data)
}

/** Records that the table opened a place from "+", so its tab stays, and answers the shelf. */
export async function openPlace(campaignId: string, place: Place) {
  const { data, error } = await (
    await client()
  ).rpc('open_chronicle_place', { target_campaign: uuid(campaignId), place })
  if (error) throw fail(error.message)
  return shelfSchema.parse(data)
}
