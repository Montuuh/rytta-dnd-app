import { z } from 'zod'
import { marketEventSchema, marketStateSchema } from './market-schema'

/** RYT-208: the DM-only server snapshot (`get_economy_snapshot`, version 1) the rules read. */
const uuid = z.string().min(1)
const gp = z.number().finite()

export const tolerances = ['strict', 'normal', 'loose'] as const
export type Tolerance = (typeof tolerances)[number]

export const curveAnchorSchema = z.object({
  level: z.number().int().min(1).max(20),
  gp: z.number().min(0).max(10_000_000),
})
export type CurveAnchor = z.infer<typeof curveAnchorSchema>

export const charterSchema = z.object({
  wealth_factor: z.number().min(0.25).max(8),
  magic_factor: z.number().min(0).max(3),
  price_index: z.number().min(0.5).max(3),
  tolerance: z.enum(tolerances),
  rewards_per_level: z.number().int().min(1).max(40),
  custom_curve: z.array(curveAnchorSchema).max(20).nullable(),
  revision: z.number().int().min(0),
})
export type Charter = z.infer<typeof charterSchema>

/** The charter the server reports before the DM has saved one (revision 0). */
export const defaultCharter: Charter = {
  wealth_factor: 1,
  magic_factor: 1,
  price_index: 1,
  tolerance: 'normal',
  rewards_per_level: 8,
  custom_curve: null,
  revision: 0,
}

export const categories = [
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
export const rarityKeys = [
  'common',
  'uncommon',
  'rare',
  'very_rare',
  'legendary',
  'artifact',
] as const
export type RarityKey = (typeof rarityKeys)[number]

const properties = z
  .object({
    attackBonus: z.number().optional(),
    damageBonus: z.number().optional(),
    acBonus: z.number().optional(),
    base: z.number().optional(),
    armorType: z.string().nullable().optional(),
    dice: z.string().nullable().optional(),
    damageType: z.string().nullable().optional(),
    rations: z.number().optional(),
    water: z.number().optional(),
  })
  .passthrough()

export const definitionSchema = z.object({
  id: uuid,
  revision: z.number().int(),
  name: z.string(),
  translations: z.record(z.string(), z.unknown()).nullable().optional(),
  category: z.enum(categories),
  rarity: z.enum(rarityKeys),
  value_gp: gp.nullable(),
  basic_key: z.string().nullable(),
  origin: z.string().nullable().optional(),
  is_template: z.boolean().optional(),
  archived: z.boolean().optional(),
  properties: properties,
  pack: z
    .object({
      cost_gp: gp,
      lot_quantity: z.number().nullable().optional(),
      lot_gp: gp.nullable().optional(),
    })
    .nullable(),
})
export type Definition = z.infer<typeof definitionSchema>

const characterSchema = z.object({
  id: uuid,
  name: z.string(),
  status: z.enum(['active', 'absent']),
  level: z.number().int().nullable(),
  gold: gp,
})
export type SnapshotCharacter = z.infer<typeof characterSchema>

const shopSchema = z.object({
  id: uuid,
  revision: z.number().int(),
  name: z.string(),
  kind: z.string().nullable().optional(),
  visibility: z.enum(['hidden', 'party', 'selected']),
  mode: z.enum(['auto', 'approval']),
  resale_percent: z.number(),
  is_open: z.boolean(),
  access: z.array(uuid),
  modifiers: z.array(z.object({ character_id: uuid, percent: z.number() })),
})
export type SnapshotShop = z.infer<typeof shopSchema>

const listingSchema = z.object({
  id: uuid,
  revision: z.number().int(),
  shop_id: uuid,
  definition_id: uuid,
  price: gp,
  stock: z.number().nullable(),
  visibility: z.enum(['shop', 'hidden', 'selected']),
  access: z.array(uuid),
})
export type SnapshotListing = z.infer<typeof listingSchema>

export const acknowledgementSchema = z.object({
  id: uuid,
  rule: z.string(),
  subject: z.string(),
  fingerprint: z.string(),
  rules_version: z.number().int(),
  note: z.string().nullable().optional(),
  created_at: z.string().optional(),
})
export type Acknowledgement = z.infer<typeof acknowledgementSchema>

/** RYT-211: the manual adjustments of the current level, per character (reconstructed history excluded). */
const journalSchema = z.object({
  reconstructed_until: z.string().nullable().optional(),
  manual: z.array(
    z.object({
      character_id: uuid,
      count: z.number(),
      unreasoned_count: z.number(),
      unreasoned_net: gp,
      last_at: z.string().nullable().optional(),
    }),
  ),
})
export type SnapshotJournal = z.infer<typeof journalSchema>

/** A promise as the snapshot lists it: open ones and those settled in the window. */
const snapshotPromiseSchema = z.object({
  id: uuid,
  quest_id: z.string().nullable(),
  quest_status: z.string().nullable().optional(),
  gold: gp.nullable(),
  status: z.enum(['open', 'paid', 'void']),
  created_at: z.string().optional(),
})
export type SnapshotPromise = z.infer<typeof snapshotPromiseSchema>

/** Where gold came from and went in one level; `from` and `to` are open at the ends. */
export const riverLevelSchema = z.object({
  /** Null in a campaign without a party level: one row, from its start. */
  level: z.number().int().nullable(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  sources: z.object({ award: gp, loot: gp, sale: gp, manual_in: gp }),
  sinks: z.object({ purchase: gp, charge: gp, manual_out: gp }),
  transfers: gp,
})
export type RiverLevel = z.infer<typeof riverLevelSchema>

/** RYT-265: the group's stash, and the gold that came into its purse from outside or left it for nowhere. */
const stashSchema = z.object({
  gold: gp,
  holdings: z.array(
    z.object({
      definition_id: uuid,
      source: z.enum(['dm', 'shop', 'player']),
      quantity: z.number(),
    }),
  ),
  /** One row per row of `river`, told apart by its start. */
  river: z.array(
    z.object({
      from: z.string().nullable(),
      loot: gp,
      sale: gp,
      manual_in: gp,
      manual_out: gp,
    }),
  ),
  reward_groups: z.number().int().min(0),
})

export const partialKeys = ['characters', 'definitions', 'listings', 'holdings', 'history'] as const

export const snapshotSchema = z.object({
  version: z.literal(1),
  generated_at: z.string(),
  since: z.string().nullable().optional(),
  partial: z.array(z.string()),
  campaign: z.object({
    party_level: z.number().int().min(1).max(20).nullable(),
    level_since: z.string().nullable().optional(),
    suggested_level: z.number().int().nullable().optional(),
  }),
  charter: charterSchema,
  characters: z.array(characterSchema),
  holdings: z.array(
    z.object({
      character_id: uuid,
      definition_id: uuid,
      source: z.enum(['dm', 'shop', 'player']),
      quantity: z.number(),
    }),
  ),
  definitions: z.array(definitionSchema),
  pack_bases: z.array(
    z.object({
      key: z.string(),
      category: z.string(),
      cost_gp: gp,
      properties: properties,
    }),
  ),
  shops: z.array(shopSchema),
  listings: z.array(listingSchema),
  flows: z.array(
    z.object({
      character_id: uuid,
      kind: z.enum(['purchase', 'sale', 'revert', 'trade', 'manual']),
      gold_in: gp,
      gold_out: gp,
      count: z.number(),
    }),
  ),
  level_history: z.array(
    z.object({
      level: z.number().int(),
      at: z.string(),
      purses: z.array(z.object({ character_id: uuid, gold: gp.nullable(), purchases: z.number() })),
    }),
  ),
  quests: z.object({
    rumour: z.number(),
    active: z.number(),
    completed: z.number(),
    failed: z.number(),
  }),
  acknowledgements: z.array(acknowledgementSchema),
  // RYT-211 (optional until its data exists): reward moments since the level-up, the journal, promises and river.
  reward_moments_since_level: z.number().int().min(0).optional(),
  journal: journalSchema.optional(),
  promises: z.array(snapshotPromiseSchema).optional(),
  river: z.array(riverLevelSchema).optional(),
  // RYT-265 (optional): without it, a party without a stash.
  stash: stashSchema.optional(),
  // RYT-212 (optional): the market events (active and the last 10 ended) and the prices without events.
  market_events: z.array(marketEventSchema).optional(),
  market_state: z.array(marketStateSchema).optional(),
})
export type Snapshot = z.infer<typeof snapshotSchema>

export type CharterDraft = Omit<Charter, 'revision'>
