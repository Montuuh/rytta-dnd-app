import { z } from 'zod'
import { itemCategories } from '@/features/inventory'
import type {
  NewsKind as ContractKind,
  NewsModule as ContractModule,
} from '@/shared/api/news-functions'
import { translationsSchema } from '@/shared/lib/translations'

/** RYT-254: what reaches a Player's tray. Kinds and payload keys follow the SQL whitelist. */
export const newsKinds = [
  'kit_undone',
  'order_decided',
  'proposal_decided',
  'trade_ended',
  'trade_invited',
  'item_received',
  'item_removed',
  'gold_changed',
  'quest_revealed',
  'quest_changed',
  'shop_opened',
  'chronicle_revealed',
  'level_available',
  'rest_resolved',
  'stash_left',
  'item_revealed',
] as const
export type NewsKind = (typeof newsKinds)[number]

export const newsModules = ['inventory', 'shops', 'quests', 'chronicles', 'party'] as const
export type NewsModule = (typeof newsModules)[number]

// The lists above must stay equal to the SQL contract's.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
export const newsContractMatches: [Same<NewsKind, ContractKind>, Same<NewsModule, ContractModule>] =
  [true, true]

const isoDate = z.iso.datetime({ offset: true })
const uuid = z.uuid()
const text = z.string().max(2000)
const note = text.nullable().default(null)
const amount = z.number().finite()
const count = z.number().int().nonnegative()

const newsItemSchema = z.object({
  event_id: uuid,
  item_id: uuid.nullable().default(null),
  definition_id: uuid.nullable().default(null),
  name: text,
  quantity: z.number(),
  /** This one item was taken back by the DM while the rest of the row stands. */
  undone: z.boolean().default(false),
})
export type NewsItem = z.infer<typeof newsItemSchema>

const goldMovementPayload = z.object({
  delta: amount,
  reason: note,
  group_id: uuid.nullable().default(null),
})

const itemsPayload = z.object({
  items: z.array(newsItemSchema).max(20).default([]),
  more: count.default(0),
  /** Unlisted items (counted in `more`) the DM has undone since. */
  more_undone: count.default(0),
  /** Gold of the same event (loot), folded into the row. */
  gold: goldMovementPayload
    .extend({
      balance_after: amount.nullable().default(null),
      undone: z.boolean().default(false),
    })
    .nullable()
    .default(null),
})

export const newsPayloadSchemas = {
  kit_undone: z.object({ items_back: count.default(0), gold_back: amount.default(0) }),
  order_decided: z.object({
    status: z.enum(['completed', 'rejected', 'countered', 'reverted']),
    order_kind: z.enum(['purchase', 'sale']),
    shop_name: note,
    total: amount.nullable().default(null),
    refunded: amount.nullable().default(null),
    dm_note: note,
  }),
  proposal_decided: z.object({
    status: z.enum(['accepted', 'merged', 'rejected']),
    proposal_kind: z.enum(['new', 'change']),
    item_name: note,
    definition_id: uuid.nullable().default(null),
    dm_note: note,
  }),
  trade_ended: z.object({
    status: z.enum(['completed', 'declined', 'cancelled']),
    trade_id: uuid,
    partner_name: note,
    got: z
      .array(z.object({ name: text, quantity: z.number() }))
      .max(10)
      .default([]),
    gold_in: amount.default(0),
    gold_out: amount.default(0),
  }),
  trade_invited: z.object({ trade_id: uuid, partner_name: note }),
  item_received: itemsPayload,
  item_removed: itemsPayload,
  gold_changed: goldMovementPayload.extend({
    balance_after: amount.nullable().default(null),
    movement: z.string().max(40),
  }),
  quest_revealed: z.object({}),
  quest_changed: z.object({}),
  shop_opened: z.object({}),
  chronicle_revealed: z.object({
    subjects: z
      .array(z.object({ type: z.enum(['person', 'chapter']), id: uuid }))
      .max(20)
      .default([]),
  }),
  level_available: z.object({ level: z.number().int().min(1).max(20) }),
  rest_resolved: z.object({
    rest_kind: z.enum(['short', 'long']),
    status: z.enum(['done', 'rejected']),
  }),
  stash_left: itemsPayload,
  /** RYT-293: something was found out. What, only the screens of its Player say. */
  item_revealed: z.object({}),
} satisfies Record<NewsKind, z.ZodType>

/** RYT-265: a thing of the stash ready to paint; a Player cannot read its definition by themselves. */
const newsThingSchema = z.object({
  definition_id: uuid,
  name: text,
  translations: translationsSchema.catch(null),
  icon: z.string(),
  category: z.enum(itemCategories).catch('gear'),
  basic_key: z.string().nullable().default(null),
  image_path: text.nullable().default(null),
})
export type NewsThing = z.infer<typeof newsThingSchema>

type Payloads = { [K in NewsKind]: z.infer<(typeof newsPayloadSchemas)[K]> }

const rowBase = z.object({
  id: uuid,
  module: z.enum(newsModules),
  character_id: uuid.nullable().default(null),
  character_name: text.nullable().default(null),
  actor_name: text.nullable().default(null),
  actor_role: z.enum(['dm', 'player']).nullable().default(null).catch(null),
  subject_id: uuid.nullable().default(null),
  subject: z
    .object({
      title: text.nullable().default(null),
      picture_path: text.nullable().default(null),
      entries: z
        .array(
          z.object({
            type: z.enum(['person', 'chapter']),
            id: uuid,
            title: text.nullable().default(null),
          }),
        )
        .default([])
        .catch([]),
      /** 'stash_left': the first three of its items, in their order. */
      things: z.array(newsThingSchema).default([]).catch([]),
    })
    .nullable()
    .default(null),
  created_at: isoDate,
  updated_at: isoDate,
  session: z
    .object({ id: uuid, episode: z.number().int().nullable().default(null), opened_at: isoDate })
    .nullable()
    .default(null),
  seen: z.boolean(),
  card_pending: z.boolean().default(false),
  undone: z.boolean().default(false),
  /** Given while the character was absent: `created_at` is that day, `updated_at` the return. */
  away: z.boolean().default(false),
})
const variant = <K extends NewsKind>(kind: K) =>
  rowBase.extend({ kind: z.literal(kind), payload: newsPayloadSchemas[kind] })

export const newsRowSchema = z.discriminatedUnion('kind', [
  variant('kit_undone'),
  variant('order_decided'),
  variant('proposal_decided'),
  variant('trade_ended'),
  variant('trade_invited'),
  variant('item_received'),
  variant('item_removed'),
  variant('gold_changed'),
  variant('quest_revealed'),
  variant('quest_changed'),
  variant('shop_opened'),
  variant('chronicle_revealed'),
  variant('level_available'),
  variant('rest_resolved'),
  variant('stash_left'),
  variant('item_revealed'),
])

/** One row of the tray, its payload narrowed by `kind`. */
export type NewsRow = z.infer<typeof newsRowSchema>
export type NewsRowOf<K extends NewsKind> = Extract<NewsRow, { kind: K }>
export type NewsPayload<K extends NewsKind> = Payloads[K]

/**
 * Parses one row. Unknown kinds (a newer server) and rows that do not match their kind's payload
 * answer null: one bad row must not empty the whole tray.
 */
export function parseNewsRow(raw: unknown): NewsRow | null {
  const parsed = newsRowSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export type NewsPage = { rows: NewsRow[]; nextBefore: string | null; dropped: number }

const pageSchema = z.object({
  rows: z.array(z.unknown()).default([]),
  next_before: isoDate.nullable().default(null),
})

/** One page of `list_my_news`. */
export function parseNewsPage(raw: unknown): NewsPage {
  const page = pageSchema.parse(raw ?? {})
  const rows = page.rows.map(parseNewsRow).filter((row): row is NewsRow => row !== null)
  return { rows, nextBefore: page.next_before, dropped: page.rows.length - rows.length }
}

export const newsSummarySchema = z.object({
  campaign_id: uuid,
  unseen: count,
  modules: z
    .array(z.string())
    .default([])
    .transform((list) =>
      list.filter((module): module is NewsModule =>
        (newsModules as readonly string[]).includes(module),
      ),
    ),
  cards: count,
  latest_at: isoDate.nullable().default(null),
})
export type NewsSummary = z.infer<typeof newsSummarySchema>

export const emptySummary = (campaignId: string): NewsSummary => ({
  campaign_id: campaignId,
  unseen: 0,
  modules: [],
  cards: 0,
  latest_at: null,
})

/** Why a news call failed; screens show a retry for `unavailable`. */
export type NewsReason = 'forbidden' | 'offline' | 'unavailable'
export class NewsError extends Error {
  readonly reason: NewsReason
  constructor(reason: NewsReason) {
    super(reason)
    this.reason = reason
  }
}
export const newsReason = (message: string): NewsReason =>
  message.includes('Forbidden') ? 'forbidden' : 'unavailable'

/** Key of the shared live-channel registry for one account's news signals. */
export const newsChannelKey = (userId: string) => `news:${userId}`

type ItemsRow = Extract<NewsRow, { kind: 'item_received' | 'item_removed' | 'stash_left' }>

/**
 * What still stands of a delivery the DM undid in part: the listed items not undone, how many
 * unlisted ones remain, and how many parts (items and gold) were undone.
 */
export function deliveryLeft(row: ItemsRow) {
  const items = row.payload.items.filter((item) => !item.undone)
  const unlisted = Math.max(0, row.payload.more - row.payload.more_undone)
  const undone =
    row.payload.items.length -
    items.length +
    Math.min(row.payload.more, row.payload.more_undone) +
    (row.payload.gold?.undone ? 1 : 0)
  const gold = row.payload.gold && !row.payload.gold.undone ? row.payload.gold : null
  return { items, unlisted, undone, gold }
}

/** Most rows a page asks for; the list RPC caps it too. */
export const newsPageSize = 50

/** Kind families, each drawn with one semantic tone: loot, gold, a yes, a no, the world moving. */
export type NewsFamily = 'loot' | 'gold' | 'yes' | 'no' | 'world'
export function newsFamily(row: NewsRow): NewsFamily {
  switch (row.kind) {
    case 'item_received':
    case 'stash_left':
    case 'item_revealed':
    case 'level_available':
      return 'loot'
    case 'gold_changed':
      return row.payload.delta < 0 ? 'no' : 'gold'
    case 'item_removed':
    case 'kit_undone':
      return 'no'
    case 'proposal_decided':
    case 'order_decided':
      return row.payload.status === 'rejected' ? 'no' : 'yes'
    case 'trade_ended':
      return row.payload.status === 'completed' ? 'yes' : 'no'
    case 'rest_resolved':
      return row.payload.status === 'done' ? 'yes' : 'no'
    case 'trade_invited':
    case 'quest_revealed':
    case 'quest_changed':
    case 'shop_opened':
    case 'chronicle_revealed':
      return 'world'
  }
}
