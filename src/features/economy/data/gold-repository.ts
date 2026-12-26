import { z } from 'zod'
import { config } from '@/shared/lib/config'
import {
  goldResultSchema,
  movementPageSchema,
  promiseSchema,
  type GoldResult,
  type MovementPage,
  type RewardPromise,
} from '../domain/gold'

// RYT-211: the gold journal adapter. All of it is DM-only; the server refuses everyone else.

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

export type GoldErrorCode =
  | 'forbidden'
  | 'stale'
  | 'quota'
  | 'insufficient'
  | 'undone'
  | 'state'
  | 'gone'
  | 'invalid'
  | 'unavailable'

/** The server's refusal as a code the interface words; the message itself is never shown. */
export function goldError(message: string): GoldErrorCode {
  // A repository failure already carries its code as its message.
  if (/^(forbidden|stale|quota|insufficient|undone|state|gone|invalid|unavailable)$/.test(message))
    return message as GoldErrorCode
  if (/Insufficient gold/i.test(message)) return 'insufficient'
  if (/Already undone/i.test(message)) return 'undone'
  if (/Stale revision/i.test(message)) return 'stale'
  if (/Quota/i.test(message)) return 'quota'
  if (/Invalid state/i.test(message)) return 'state'
  if (/Forbidden|permission denied/i.test(message)) return 'forbidden'
  if (/unavailable/i.test(message)) return 'gone'
  if (/Invalid|Request mismatch/i.test(message)) return 'invalid'
  return 'unavailable'
}

const fail = (error: { message: string }): never => {
  throw new Error(goldError(error.message))
}

export type GoldPayload = Record<string, unknown>

/** Gives gold (`award_gold`) or charges it (`charge_gold`): one batch, idempotent per request id. */
export async function moveGold(
  campaignId: string,
  direction: 'give' | 'charge',
  payload: GoldPayload,
  requestId: string,
): Promise<GoldResult> {
  const { data, error } = await (
    await client()
  ).rpc(direction === 'give' ? 'award_gold' : 'charge_gold', {
    target_campaign: z.uuid().parse(campaignId),
    payload: payload as never,
    request_id: z.uuid().parse(requestId),
  })
  if (error) return fail(error)
  return goldResultSchema.parse(data)
}

/** Reverses an award or a charge with compensating rows; an award that paid a promise reopens it. */
export async function undoGold(
  campaignId: string,
  group: string,
  requestId: string,
): Promise<GoldResult> {
  const { data, error } = await (
    await client()
  ).rpc('undo_gold', {
    target_campaign: z.uuid().parse(campaignId),
    target_group: z.uuid().parse(group),
    request_id: z.uuid().parse(requestId),
  })
  if (error) return fail(error)
  return goldResultSchema.parse(data)
}

export const movementPageSize = 40

export async function listGoldMovements(
  campaignId: string,
  options: { character: string | null; before: string | null },
  signal: AbortSignal,
): Promise<MovementPage> {
  const { data, error } = await (
    await client()
  )
    .rpc('list_gold_movements', {
      target_campaign: z.uuid().parse(campaignId),
      target_character: options.character ? z.uuid().parse(options.character) : null,
      before_at: options.before,
      max_rows: movementPageSize,
      with_starting: true,
      with_stash: true,
    })
    .abortSignal(signal)
  if (error) return fail(error)
  return movementPageSchema.parse(data)
}

export async function listRewardPromises(
  campaignId: string,
  questId: string | null,
  signal: AbortSignal,
): Promise<RewardPromise[]> {
  const { data, error } = await (
    await client()
  )
    .rpc('list_reward_promises', {
      target_campaign: z.uuid().parse(campaignId),
      target_quest: questId ? z.uuid().parse(questId) : null,
    })
    .abortSignal(signal)
  if (error) return fail(error)
  return promiseSchema.array().parse(data)
}

export type PromiseInput = {
  questId: string | null
  encounterId: string | null
  gold: number | null
  itemsNote: string
  promisedBy: string
}

/** Creates (revision 0) or edits an open promise. */
export async function saveRewardPromise(
  campaignId: string,
  promiseId: string,
  revision: number,
  input: PromiseInput,
  requestId: string,
): Promise<RewardPromise> {
  const payload = {
    ...(input.questId ? { quest_id: input.questId } : {}),
    ...(input.encounterId ? { encounter_id: input.encounterId } : {}),
    gold: input.gold,
    items_note: input.itemsNote.trim(),
    promised_by: input.promisedBy.trim(),
  }
  const { data, error } = await (
    await client()
  ).rpc('save_reward_promise', {
    target_campaign: z.uuid().parse(campaignId),
    target_promise: z.uuid().parse(promiseId),
    expected_revision: revision,
    payload,
    request_id: z.uuid().parse(requestId),
  })
  if (error) return fail(error)
  return promiseSchema.parse(data)
}

export async function setRewardPromiseStatus(
  campaignId: string,
  promiseId: string,
  revision: number,
  status: 'open' | 'paid' | 'void',
  requestId: string,
): Promise<RewardPromise> {
  const { data, error } = await (
    await client()
  ).rpc('set_reward_promise_status', {
    target_campaign: z.uuid().parse(campaignId),
    target_promise: z.uuid().parse(promiseId),
    expected_revision: revision,
    new_status: status,
    request_id: z.uuid().parse(requestId),
  })
  if (error) return fail(error)
  return promiseSchema.parse(data)
}
