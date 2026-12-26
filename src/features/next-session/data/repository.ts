import { config } from '@/shared/lib/config'
import {
  NextSessionError,
  nextSessionReason,
  nextSessionSchema,
  type DateDraft,
  type NextDate,
} from '../domain/next-session'
import type { AnswerInput } from '../domain/people'

/** RYT-263: the four functions of the next session. Every one answers the whole state. */

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new NextSessionError('unavailable')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

function read({ data, error }: { data: unknown; error: { message: string } | null }) {
  if (error) throw new NextSessionError(nextSessionReason(error.message))
  return nextSessionSchema.parse(data)
}

export const getNextSession = async (campaignId: string, signal: AbortSignal) =>
  read(
    await (
      await client()
    )
      .rpc('get_next_session', { target_campaign: campaignId })
      .abortSignal(signal),
  )

export type SetInput = {
  draft: DateDraft
  /** The date the DM had on screen; null for none. */
  seen: Pick<NextDate, 'id' | 'revision'> | null
  requestId: string
}

export const setNextSession = async (campaignId: string, { draft, seen, requestId }: SetInput) =>
  read(
    await (
      await client()
    ).rpc('set_next_session', {
      target_campaign: campaignId,
      session_day: draft.day,
      session_time: draft.time,
      session_zone: draft.zone,
      session_place: draft.place.trim(),
      session_note: draft.note.trim(),
      seen_session: seen?.id ?? null,
      seen_revision: seen?.revision ?? null,
      request_id: requestId,
    }),
  )

export async function finishGame(campaignId: string) {
  const { error } = await (await client()).rpc('finish_game', { target_campaign: campaignId })
  if (error) throw new NextSessionError(nextSessionReason(error.message))
}

export type RemoveInput = { seen: Pick<NextDate, 'id' | 'revision'>; requestId: string }

export const removeNextSession = async (campaignId: string, { seen, requestId }: RemoveInput) =>
  read(
    await (
      await client()
    ).rpc('remove_next_session', {
      target_campaign: campaignId,
      seen_session: seen.id,
      seen_revision: seen.revision,
      request_id: requestId,
    }),
  )

export const answerNextSession = async (
  campaignId: string,
  { session, answer, note, requestId }: AnswerInput,
) =>
  read(
    await (
      await client()
    ).rpc('answer_next_session', {
      target_campaign: campaignId,
      target_session: session.id,
      seen_day: session.day_revision,
      going: answer === 'yes',
      answer_note: note.trim(),
      request_id: requestId,
    }),
  )
