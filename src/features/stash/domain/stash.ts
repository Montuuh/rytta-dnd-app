import { z } from 'zod'
import {
  itemCategories,
  itemPropertiesSchema,
  rarities,
  slotKinds,
  type ItemDefinition,
} from '@/features/inventory'
import { gpAmount } from '@/shared/lib/money'
import { descriptionLimit, translationsSchema } from '@/shared/lib/translations'

/** RYT-265: the group's stash, as the server answers it (`src/shared/api/stash-functions.ts`). */
const at = z.iso.datetime({ offset: true })
const picture = z.string().nullable()

const stashItemSchema: z.ZodType<ItemDefinition> = z.object({
  id: z.uuid(),
  campaign_id: z.uuid(),
  name: z.string().min(1).max(100),
  category: z.enum(itemCategories),
  icon: z.string(),
  rarity: z.enum(rarities),
  weight_tenths: z.number(),
  weight_lb: z.coerce.number().optional(),
  value_gp: z.coerce.number().pipe(gpAmount).nullable(),
  description: z.string().max(descriptionLimit),
  translations: translationsSchema,
  basic_key: z.string().nullable().optional(),
  is_template: z.boolean().optional(),
  slot_kind: z.enum(slotKinds),
  properties: itemPropertiesSchema.catch({}),
  origin: z.enum(['dm', 'player', 'srd']),
  image_path: picture.optional(),
  archived: z.boolean(),
  created_by: z.uuid().nullable(),
  revision: z.number().int(),
})

const lotSchema = z.object({
  id: z.uuid(),
  quantity: z.number().int().positive(),
  source: z.enum(['dm', 'player', 'shop']),
  custom_name: z.string().nullable(),
  image_path: picture,
  notes: z.string(),
  created_at: at,
  definition: stashItemSchema,
})
export type StashLot = z.infer<typeof lotSchema>

const moveSchema = z.object({
  group_id: z.uuid(),
  kind: z.enum([
    'left',
    'took',
    'returned',
    'loot',
    'removed',
    'gold_in',
    'gold_out',
    'gold_loot',
    'shared',
    'sold',
    'sold_back',
  ]),
  at,
  who: z.object({ character_id: z.uuid(), name: z.string(), me: z.boolean() }).nullable(),
  by_dm: z.union([z.string(), z.null(), z.literal(false)]),
  item: z
    .object({
      definition_id: z.uuid(),
      name: z.string(),
      translations: translationsSchema,
      icon: z.string(),
      category: z.enum(itemCategories),
      basic_key: z.string().nullable(),
      image_path: picture,
      custom_name: z.string().nullable(),
    })
    .nullable(),
  quantity: z.number().int().nullable(),
  gold: z.coerce.number().nullable(),
  people: z.number().int().nullable(),
  returnable: z.number().int().min(0),
})
export type StashMove = z.infer<typeof moveSchema>

/** A kind of movement this version does not know is left out: it never hides the stash itself. */
const movesSchema = z.array(z.unknown()).transform((rows) =>
  rows.flatMap((row) => {
    const move = moveSchema.safeParse(row)
    return move.success ? [move.data] : []
  }),
)

const personSchema = z.object({
  character_id: z.uuid(),
  name: z.string(),
  class_key: z.string().nullable(),
  here: z.boolean(),
  me: z.boolean(),
  user_id: z.uuid().nullable().optional(),
})
export type StashPerson = z.infer<typeof personSchema>

export const stashSchema = z.object({
  revision: z.number().int(),
  gold: z.coerce.number().min(0),
  dm: z.boolean(),
  me: z
    .object({
      character_id: z.uuid(),
      name: z.string(),
      gold: z.coerce.number().min(0),
      here: z.boolean(),
    })
    .nullable(),
  people: personSchema.array(),
  lots: lotSchema.array(),
  moves: movesSchema,
  more_moves: z.boolean(),
  gold_moves: movesSchema,
  more_gold: z.boolean(),
})
export type Stash = z.infer<typeof stashSchema>

export const stashAnswerSchema = z.object({
  group_id: z.uuid(),
  quantity: z.number().int().optional(),
  gold: z.coerce.number().optional(),
  stash: stashSchema,
})
export type StashAnswer = z.infer<typeof stashAnswerSchema>

export const stashMovesPageSchema = z.object({ moves: movesSchema, next_before: at.nullable() })

export type StashReason =
  | 'gone'
  | 'less'
  | 'gold'
  | 'stale'
  | 'full'
  | 'character'
  | 'forbidden'
  | 'unavailable'
  | 'nothing'
  | 'cursed'
  /** Nothing was sent. */
  | 'offline'
  /** It left and no answer came: it may have been done. Only the same request may follow. */
  | 'lost'

const reasons: [string, StashReason][] = [
  ['Nothing to return', 'nothing'],
  ['Item unavailable', 'gone'],
  ['Item equipped', 'gone'],
  ['Cursed', 'cursed'],
  ['Insufficient quantity', 'less'],
  ['Insufficient gold', 'gold'],
  ['Stale revision', 'stale'],
  ['Stash full', 'full'],
  ['Character unavailable', 'character'],
  ['Character in play', 'character'],
  ['Character absent', 'character'],
  ['Forbidden', 'forbidden'],
]

/** Why the server refused, from its message. */
export const stashError = (message: string): StashReason =>
  reasons.find(([needle]) => message.includes(needle))?.[1] ?? 'unavailable'

export class StashError extends Error {
  readonly reason: StashReason
  /** Whether the request left this device. */
  readonly left: boolean
  constructor(reason: StashReason, left = false) {
    super(reason)
    this.reason = reason
    this.left = left
  }
}
export const reasonOf = (error: unknown): StashReason =>
  error instanceof StashError ? error.reason : 'unavailable'
