import { z } from 'zod'
import { config } from '@/shared/lib/config'
import {
  endResultSchema,
  startResultSchema,
  type EndResult,
  type StartResult,
} from '../domain/market-schema'

// RYT-212: the market events adapter. Both writes are DM-only; the server refuses everyone else.

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

export type MarketErrorCode =
  'forbidden' | 'stale' | 'quota' | 'ended' | 'gone' | 'invalid' | 'unavailable'

/** The server's refusal as a code the interface words; the message itself is never shown. */
export function marketError(message: string): MarketErrorCode {
  if (/Stale revision/i.test(message)) return 'stale'
  if (/Quota/i.test(message)) return 'quota'
  if (/Invalid state/i.test(message)) return 'ended'
  if (/Forbidden|permission denied/i.test(message)) return 'forbidden'
  if (/unavailable/i.test(message)) return 'gone'
  if (/Invalid|Request mismatch/i.test(message)) return 'invalid'
  return 'unavailable'
}

const codes: readonly string[] = [
  'forbidden',
  'stale',
  'quota',
  'ended',
  'gone',
  'invalid',
  'unavailable',
]

/** The code a failed mutation carries (the adapter already turned the server's message into one). */
export const errorCode = (error: Error | null): MarketErrorCode | null =>
  error
    ? codes.includes(error.message)
      ? (error.message as MarketErrorCode)
      : 'unavailable'
    : null

const fail = (error: { message: string }): never => {
  throw new Error(marketError(error.message))
}

export type StartPayload = {
  name: string
  player_line: string | null
  percent: number
  categories: string[]
  shop_ids: string[]
}

/** Starts an event: the listings in scope are repriced in one step. Idempotent per request id. */
export async function startMarketEvent(
  campaignId: string,
  eventId: string,
  payload: StartPayload,
  requestId: string,
): Promise<StartResult> {
  const { data, error } = await (
    await client()
  ).rpc('start_market_event', {
    target_campaign: z.uuid().parse(campaignId),
    target_event: z.uuid().parse(eventId),
    payload,
    request_id: z.uuid().parse(requestId),
  })
  if (error) return fail(error)
  return startResultSchema.parse(data)
}

/** Ends an event: its untouched listings go back to their base; a price edited by hand stays. */
export async function endMarketEvent(
  campaignId: string,
  eventId: string,
  revision: number,
  requestId: string,
): Promise<EndResult> {
  const { data, error } = await (
    await client()
  ).rpc('end_market_event', {
    target_campaign: z.uuid().parse(campaignId),
    target_event: z.uuid().parse(eventId),
    expected_revision: revision,
    request_id: z.uuid().parse(requestId),
  })
  if (error) return fail(error)
  return endResultSchema.parse(data)
}
