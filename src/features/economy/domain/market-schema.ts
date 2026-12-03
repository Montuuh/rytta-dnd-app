import { z } from 'zod'

/** RYT-212: the market events and the listing price state the snapshot (version 1, optional) carries. */
export const marketCategories = [
  'weapon',
  'armor',
  'shield',
  'gear',
  'consumable',
  'ammo',
  'tool',
  'treasure',
  'quest',
] as const
export type MarketCategory = (typeof marketCategories)[number]

export const marketEventSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  player_line: z.string().nullable(),
  percent: z.number().int().min(-75).max(300),
  categories: z.array(z.enum(marketCategories)).min(1),
  shop_ids: z.array(z.string()).min(1),
  status: z.enum(['active', 'ended']),
  listing_ids: z.array(z.string()),
  started_at: z.string(),
  ended_at: z.string().nullable(),
  revision: z.number().int().min(1),
})
export type MarketEvent = z.infer<typeof marketEventSchema>

/** The price a listing held without events, and the price the last event write left on it. */
export const marketStateSchema = z.object({
  listing_id: z.string(),
  base_price: z.number().finite(),
  event_price: z.number().finite(),
})
export type MarketState = z.infer<typeof marketStateSchema>

/** What `start_market_event` and `end_market_event` answer. */
const changedSchema = z.object({
  listing_id: z.string(),
  shop_id: z.string(),
  definition_id: z.string(),
  before: z.number(),
  after: z.number(),
})
export const startResultSchema = z.object({
  event: marketEventSchema,
  changed: z.array(changedSchema),
})
export const endResultSchema = z.object({
  event: marketEventSchema,
  restored: z.array(changedSchema),
  kept: z.array(
    z.object({
      listing_id: z.string(),
      shop_id: z.string(),
      definition_id: z.string(),
      price: z.number(),
    }),
  ),
})
export type StartResult = z.infer<typeof startResultSchema>
export type EndResult = z.infer<typeof endResultSchema>

/** The Player lines of one shop (`get_shop_market_notes`). */
export const marketNotesSchema = z.array(z.object({ line: z.string() }))
