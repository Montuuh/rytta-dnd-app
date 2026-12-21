import { z } from 'zod'
import { config } from '@/shared/lib/config'
import { trackLiveChannel } from '@/shared/lib/live-poll'
import { chapterSchema } from '../domain/book'
import {
  addedNoteSchema,
  liveError,
  liveSchema,
  liveSessionSchema,
  sessionNotesSchema,
  type LiveNotePayload,
} from '../domain/live'
import { shareKey } from '../domain/summary'

/** RYT-218: the open session's live notes and the chapter draft they become. */

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('unavailable')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

const fail = (message: string) => new Error(liveError(message))
const uuid = (value: string) => z.uuid().parse(value)

export async function getLive(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_chronicle_live', { target_campaign: uuid(campaignId) })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return liveSchema.parse(data)
}

export async function getSessionNotes(campaignId: string, chapterId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_chronicle_session_notes', {
      target_campaign: uuid(campaignId),
      target_chapter: uuid(chapterId),
    })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return sessionNotesSchema.parse(data)
}

/** Sends one note; sending the same note again answers the first one. */
export async function addLiveNote(campaignId: string, noteId: string, payload: LiveNotePayload) {
  const { data, error } = await (
    await client()
  ).rpc('add_chronicle_live_note', {
    target_campaign: uuid(campaignId),
    target_note: uuid(noteId),
    payload,
  })
  if (error) throw fail(error.message)
  return addedNoteSchema.parse(data)
}

export async function deleteLiveNote(campaignId: string, noteId: string) {
  const { error } = await (
    await client()
  ).rpc('delete_chronicle_live_note', {
    target_campaign: uuid(campaignId),
    target_note: uuid(noteId),
  })
  if (error) throw fail(error.message)
}

/**
 * RYT-255 (R1): the DM opens a session before its first note. Answers the live object as the DM
 * reads it; asking again, or while one is open, answers the open session (`opened` false).
 */
export async function openSession(campaignId: string, requestId: string) {
  const { data, error } = await (
    await client()
  ).rpc('open_chronicle_session', {
    target_campaign: uuid(campaignId),
    request_id: uuid(requestId),
  })
  if (error) throw fail(error.message)
  const { opened, ...live } = liveSchema.extend({ opened: z.boolean() }).parse(data)
  return { opened, live }
}

export type CloseDraft = {
  episode: number
  title: string
  played_on: string | null
  skip: string[]
  /** RYT-258: the summary for the table; left out, a summary already written in the episode stays. */
  summary?: string
  /** The revision of the episode's chapter the DM read; if it moved, the close answers `stale`. */
  summary_revision?: number | null
  /** The box "Los jugadores lo leen…" (T3), only while it is on screen: see `shareKey`. */
  share?: boolean
}

/** Closes the session into one chapter draft; a retried close answers the same chapter. */
export async function closeSession(
  campaignId: string,
  sessionId: string,
  chapterId: string,
  { share, ...draft }: CloseDraft,
) {
  const { data, error } = await (
    await client()
  ).rpc('close_chronicle_session', {
    target_campaign: uuid(campaignId),
    target_session: uuid(sessionId),
    target_chapter: uuid(chapterId),
    payload: { ...draft, ...shareKey(share) },
  })
  if (error) throw fail(error.message)
  return z.object({ session: liveSessionSchema, chapter: chapterSchema.nullable() }).parse(data)
}

export const liveChannelKey = (campaignId: string) => `chronicles-live:${campaignId}`
const signalRow = z.object({ live_revision: z.number().optional() })

/** Follows the live half of the chronicle signal; polling covers a missing channel. */
export function subscribeLive(campaignId: string, onChange: () => void) {
  let stop: (() => void) | undefined
  let cancelled = false
  let last: number | null = null
  const status = trackLiveChannel(liveChannelKey(campaignId))
  void (async () => {
    try {
      const db = await client()
      const { activeSchema } = await import('@/shared/api/supabase')
      const campaign = uuid(campaignId)
      const channel = db
        .channel(`chronicles-live:${campaign}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: activeSchema(),
            table: 'chronicle_signals',
            filter: `campaign_id=eq.${campaign}`,
          },
          (change) => {
            const row = signalRow.safeParse(change.new)
            const next = row.success ? (row.data.live_revision ?? null) : null
            // The cast and the book move the same row: only a live change reloads the notes.
            if (next !== null && next === last) return
            last = next
            onChange()
          },
        )
        .subscribe((next) => {
          if (cancelled) return
          status.set(next === 'SUBSCRIBED')
          if (next === 'SUBSCRIBED') onChange()
        })
      stop = () => void db.removeChannel(channel)
      if (cancelled) stop()
    } catch {
      // Polling keeps the notes fresh without realtime.
    }
  })()
  return () => {
    cancelled = true
    status.release()
    stop?.()
  }
}
