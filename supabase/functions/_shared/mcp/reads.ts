// RYT-234 (ADR 067): reads the MCP tools share. They run with the member's database client, so RLS
// decides what comes back; each one keeps only what a tool needs, with the ids a write needs.
import type { Db } from '../ai/tools.ts'
import { ToolError } from './core.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** The member's character in play in the campaign, if any. */
export async function characterInPlay(db: Db, campaignId: string): Promise<string | null> {
  const [own] = await db.select(
    'characters',
    'id',
    { campaign_id: campaignId, user_id: db.user, is_active: true },
    1,
  )
  return own ? text(own.id) || null : null
}

/** One of the member's own characters in the campaign, or an error the model can read. */
export async function ownCharacter(db: Db, campaignId: string, characterId: unknown) {
  const id =
    typeof characterId === 'string' && characterId
      ? characterId
      : await characterInPlay(db, campaignId)
  if (!id) throw new ToolError('The member has no character in play in this campaign.')
  const [row] = await db.select(
    'characters',
    'id,name',
    { campaign_id: campaignId, id, user_id: db.user },
    1,
  )
  if (!row) throw new ToolError("That character is not the member's own.")
  return { id: text(row.id), name: text(row.name) }
}

/** The storefront as a tool returns it: ids, prices for this character, stock. */
export function storefront(front: unknown) {
  if (!isRecord(front)) return { character_id: null, gold: null, shops: [] }
  return {
    character_id: front.character_id,
    gold: num(front.gold),
    shops: (Array.isArray(front.shops) ? front.shops : []).filter(isRecord).map((shop) => ({
      shop_id: shop.id,
      name: shop.name,
      ...(text(shop.description) ? { description: text(shop.description).slice(0, 300) } : {}),
      open: shop.is_open !== false,
      purchases_wait_for_dm: shop.mode === 'approval',
      sells: (Array.isArray(shop.listings) ? shop.listings : [])
        .filter(isRecord)
        .slice(0, 60)
        .map((listing) => {
          const item = isRecord(listing.item) ? listing.item : {}
          return {
            listing_id: listing.id,
            item: item.name,
            rarity: item.rarity,
            price_gp: listing.unit_price ?? listing.price,
            ...(listing.stock === null || listing.stock === undefined
              ? {}
              : { stock: listing.stock }),
          }
        }),
    })),
  }
}

export interface Stack {
  item_id: string
  name: string
  quantity: number
  equipped: string | null
  slot_kind: string | null
  category: string | null
  /** Only for an item that asks for it: none yet, waiting for the next rest, or attuned. */
  attunement?: 'needed' | 'pending' | 'attuned'
  /** RYT-293: its carrier does not know what it is; `studying`, the next rest examines it. */
  unidentified?: true
  studying?: true
  revision: number
}

/** The member's own character's carried stacks, with what a write needs. */
export async function ownStacks(db: Db, campaignId: string, characterId: string): Promise<Stack[]> {
  const stacks = await db.select(
    'inventory_items',
    'id,definition_id,quantity,equipped_slot,attunement,revision',
    { campaign_id: campaignId, character_id: characterId },
    300,
  )
  if (!stacks.length) return []
  const definitions = await db.select(
    'item_definitions',
    'id,name,category,slot_kind,properties',
    { campaign_id: campaignId },
    2000,
  )
  const known = new Map(definitions.map((d) => [text(d.id), d]))
  // The mark is on one row of the item; it counts for every copy the character has.
  const marks = new Map(
    stacks
      .filter((stack) => stack.attunement === 'attuned' || stack.attunement === 'pending')
      .map((stack) => [text(stack.definition_id), stack.attunement as 'attuned' | 'pending']),
  )
  return stacks.map((stack) => {
    const definition = known.get(text(stack.definition_id)) ?? {}
    const properties = (definition.properties ?? {}) as Record<string, unknown>
    return {
      item_id: text(stack.id),
      name: text(definition.name) || 'item',
      quantity: num(stack.quantity) ?? 0,
      equipped: text(stack.equipped_slot) || null,
      slot_kind: text(definition.slot_kind) || null,
      category: text(definition.category) || null,
      ...(properties.attunement === true
        ? { attunement: marks.get(text(stack.definition_id)) ?? ('needed' as const) }
        : {}),
      ...(properties.unidentified === true ? { unidentified: true as const } : {}),
      ...(stack.attunement === 'study' ? { studying: true as const } : {}),
      revision: num(stack.revision) ?? 0,
    }
  })
}

/** One carried stack of the member's character, or an error. */
export async function ownStack(db: Db, campaignId: string, itemId: string) {
  const [row] = await db.select(
    'inventory_items',
    'id,character_id',
    { campaign_id: campaignId, id: itemId },
    1,
  )
  if (!row) throw new ToolError('No such item in this campaign.')
  const character = await ownCharacter(db, campaignId, text(row.character_id))
  const stack = (await ownStacks(db, campaignId, character.id)).find((s) => s.item_id === itemId)
  if (!stack) throw new ToolError("That item is not carried by the member's character.")
  return { stack, character }
}
