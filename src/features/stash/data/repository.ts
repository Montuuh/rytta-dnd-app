import { z } from 'zod'
import type { StashLeaveLine, StashTakeLine } from '@/shared/api/stash-functions'
import { config } from '@/shared/lib/config'
import { trackLiveChannel } from '@/shared/lib/live-poll'
import { isRefusal } from '../domain/request'
import {
  stashAnswerSchema,
  StashError,
  stashError,
  stashMovesPageSchema,
  stashSchema,
} from '../domain/stash'

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new StashError('unavailable')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}
const uuid = (value: string) => z.uuid().parse(value)

export async function loadStash(campaignId: string, signal?: AbortSignal) {
  const call = (await client()).rpc('get_stash', { target_campaign: uuid(campaignId) })
  const { data, error } = await (signal ? call.abortSignal(signal) : call)
  if (error) throw new Error(stashError(error.message))
  return stashSchema.parse(data)
}

export type MovesOf = 'things' | 'gold'
export async function loadStashMoves(
  campaignId: string,
  of: MovesOf,
  before: string | null,
  rows: number,
  signal?: AbortSignal,
) {
  const call = (await client()).rpc('list_stash_moves', {
    target_campaign: uuid(campaignId),
    of,
    before_at: before,
    max_rows: rows,
  })
  const { data, error } = await (signal ? call.abortSignal(signal) : call)
  if (error) throw new Error(stashError(error.message))
  return stashMovesPageSchema.parse(data)
}

export type StashAction =
  | { kind: 'leave'; characterId: string; lines: StashLeaveLine[] }
  | { kind: 'take'; characterId: string; lines: StashTakeLine[] }
  | { kind: 'return'; characterId: string; groupId: string }
  /** Above 0 puts in, below 0 takes out; without a character, the DM's own hand. */
  | { kind: 'gold'; characterId: string | null; amount: number }
  | { kind: 'share'; characterIds: string[]; seenGold: number }
  | { kind: 'remove'; lines: StashTakeLine[] }
  | { kind: 'passAll'; characterId: string }

const answerMs = 20_000

export async function changeStash(campaignId: string, action: StashAction, requestId: string) {
  const db = await client()
  const target = { target_campaign: uuid(campaignId), request_id: requestId }
  const call = () => {
    switch (action.kind) {
      case 'leave':
        return db.rpc('leave_in_stash', {
          ...target,
          target_character: action.characterId,
          lines: action.lines,
        })
      case 'take':
        return db.rpc('take_from_stash', {
          ...target,
          target_character: action.characterId,
          lines: action.lines,
        })
      case 'return':
        return db.rpc('return_to_stash', {
          ...target,
          target_group: action.groupId,
          target_character: action.characterId,
        })
      case 'gold':
        return db.rpc('change_stash_gold', {
          ...target,
          target_character: action.characterId,
          amount: action.amount,
        })
      case 'share':
        return db.rpc('share_stash_gold', {
          ...target,
          target_characters: action.characterIds,
          seen_gold: action.seenGold,
        })
      case 'remove':
        return db.rpc('remove_from_stash', { ...target, lines: action.lines })
      case 'passAll':
        return db.rpc('stash_all_of', { ...target, target_character: action.characterId })
    }
  }
  // A line that hangs would hold the sheet for ever: after a while it is an answer that never came.
  const { data, error } = await call().abortSignal(AbortSignal.timeout(answerMs))
  if (error) throw new StashError(isRefusal(error.code) ? stashError(error.message) : 'lost', true)
  const answer = stashAnswerSchema.safeParse(data)
  if (!answer.success) throw new StashError('lost', true)
  return answer.data
}

export const stashChannelKey = (campaignId: string) => `stash:${campaignId}`

/** Follows the campaign's secret-free signal; polling covers a missing channel. */
export function subscribeStash(campaignId: string, onChange: () => void) {
  let stop: (() => void) | undefined
  let cancelled = false
  const status = trackLiveChannel(stashChannelKey(campaignId))
  void (async () => {
    try {
      const db = await client()
      const { activeSchema } = await import('@/shared/api/supabase')
      const campaign = uuid(campaignId)
      const channel = db
        .channel(stashChannelKey(campaign))
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: activeSchema(),
            table: 'stash_signals',
            filter: `campaign_id=eq.${campaign}`,
          },
          () => onChange(),
        )
        .subscribe((next) => {
          if (cancelled) return
          status.set(next === 'SUBSCRIBED')
          // A (re)connection may have missed a change.
          if (next === 'SUBSCRIBED') onChange()
        })
      stop = () => void db.removeChannel(channel)
      if (cancelled) stop()
    } catch {
      // The poll keeps the stash fresh without realtime.
    }
  })()
  return () => {
    cancelled = true
    status.release()
    stop?.()
  }
}
