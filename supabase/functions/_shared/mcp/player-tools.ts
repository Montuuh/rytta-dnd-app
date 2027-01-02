// RYT-234 (ADR 067, D3 A): what a Player's own AI may do, through the RPCs the app uses. Item
// proposals, prose on the member's own sheet, equipping and rest requests run at once; using up an
// item, buying and inviting a teammate to trade wait for the member's approval in Rytta (D5).
import * as z from 'zod'
import { groupStash } from '../ai/tools.ts'
import type { ToolContext, ToolDefinition } from './catalog.ts'
import { ToolError } from './core.ts'
import { queue } from './pending.ts'
import { ownCharacter, ownStack, ownStacks, storefront } from './reads.ts'

const campaignId = z.string().uuid().describe('A campaign id from my_campaigns.')
const characterId = z
  .string()
  .uuid()
  .optional()
  .describe("The member's character; empty for their character in play.")
const itemId = z.string().uuid().describe('An item_id from my_inventory.')

const categories = [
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
const rarities = ['common', 'uncommon', 'rare', 'very_rare', 'legendary', 'artifact'] as const
const slotKinds = [
  'head',
  'neck',
  'cloak',
  'body',
  'hands',
  'wrists',
  'belt',
  'feet',
  'ring',
  'one_hand',
  'two_hands',
  'shield',
  'none',
] as const
const slots = [
  'head',
  'neck',
  'cloak',
  'body',
  'hands',
  'wrists',
  'belt',
  'feet',
  'ring_1',
  'ring_2',
  'main_hand',
  'off_hand',
] as const

/** The item draft both proposal tools send, as the database's item_draft accepts it. */
export const itemDraft = {
  name: z.string().min(1).max(100),
  category: z.enum(categories),
  rarity: z.enum(rarities).default('common'),
  description: z.string().max(4000).default(''),
  slot_kind: z.enum(slotKinds).default('none'),
  weight_lb: z.number().min(0).max(10000).optional(),
}

export const draftOf = (args: Record<string, unknown>) => ({
  name: args.name,
  category: args.category,
  rarity: args.rarity ?? 'common',
  description: args.description ?? '',
  slot_kind: args.slot_kind ?? 'none',
  ...(typeof args.weight_lb === 'number' ? { weight_lb: args.weight_lb } : {}),
})

const campaign = (args: Record<string, unknown>) => String(args.campaign_id)

/** The fields of a sheet a Player's AI may write: prose only, never numbers or rules. */
export const proseFields = [
  'appearance',
  'notes',
  'alignment',
  'languages',
  'proficiencies',
] as const
/** The same limits the database checks in save_sheet_prose. */
const proseLimits: Record<(typeof proseFields)[number], number> = {
  appearance: 2000,
  notes: 4000,
  alignment: 40,
  languages: 500,
  proficiencies: 1000,
}

async function updateSheet(context: ToolContext, args: Record<string, unknown>) {
  const c = campaign(args)
  const character = await ownCharacter(context.db, c, args.character_id)
  const [sheet] = await context.db.select(
    'character_sheets',
    'revision',
    { campaign_id: c, character_id: character.id },
    1,
  )
  if (!sheet) throw new ToolError('This character has no sheet yet; create it in Rytta first.')
  const fields: Record<string, string> = {}
  for (const field of proseFields) {
    const value = args[field]
    if (typeof value === 'string') fields[field] = value
  }
  if (!Object.keys(fields).length) throw new ToolError('Name at least one field to change.')
  // The database merges only these keys and refuses a sheet that was never started.
  await context.db.rpc('save_sheet_prose', {
    target_campaign: c,
    target_character: character.id,
    expected_revision: sheet.revision,
    fields,
    request_id: context.action,
  })
  return { character: character.name, changed: Object.keys(fields) }
}

async function buy(context: ToolContext, args: Record<string, unknown>) {
  const c = campaign(args)
  const character = await ownCharacter(context.db, c, args.character_id)
  const front = storefront(
    await context.db.rpc('get_storefront', { target_campaign: c, target_character: character.id }),
  )
  const shop = front.shops.find((s) => s.shop_id === args.shop_id)
  if (!shop) throw new ToolError('That shop is not open to this character.')
  const lines = (args.lines as { listing_id: string; quantity: number }[]).map((line) => {
    const listing = shop.sells.find((l) => l.listing_id === line.listing_id)
    if (!listing) throw new ToolError('One of the listings is not sold in that shop.')
    const price = Number(listing.price_gp)
    if (!Number.isFinite(price)) throw new ToolError('That item has no price for this character.')
    return { ...line, unit_price: price, item: String(listing.item) }
  })
  const total = lines.reduce((sum, line) => sum + line.unit_price * line.quantity, 0)
  const note = typeof args.note === 'string' && args.note.trim() ? args.note.trim() : null
  // The member sees every word the DM would read with the order.
  const notes = [
    shop.purchases_wait_for_dm ? 'The DM approves purchases in this shop.' : '',
    note ? `Note to the DM: ${note}` : '',
  ].filter(Boolean)
  const gold = front.gold
  return queue(
    context,
    'checkout',
    {
      title: `${character.name} buys at ${String(shop.name)}`,
      lines: [
        ...lines.map((line) => ({
          label: `${line.quantity} × ${line.item}`,
          after: line.unit_price * line.quantity,
        })),
        ...(gold === null
          ? []
          : [{ label: `Gold of ${character.name}`, before: gold, after: gold - total }]),
      ],
      ...(notes.length ? { note: notes.join(' ') } : {}),
    },
    {
      shop: args.shop_id,
      character: character.id,
      lines: lines.map((line) => ({
        listing_id: line.listing_id,
        quantity: line.quantity,
        unit_price: line.unit_price,
      })),
      note,
    },
  )
}

export const playerTools: ToolDefinition[] = [
  {
    name: 'my_inventory',
    title: 'My inventory',
    toolset: 'player',
    write: false,
    description:
      "What the member's character carries: item_id, name, quantity, where it is equipped, what slot it fits and, for magic that asks for it, the attunement (`needed`, `pending` until the next rest, or `attuned`): its magic does nothing before. `unidentified`: it hides something the member does not know; never guess what. They examine it in Rytta during a rest (`studying`: it waits for the next). Use item_id with equip_item, unequip_item, attune_item, use_item and propose_item_change. `stash` is what the group keeps together, gold and things: nobody carries it, and it is taken in Rytta only.",
    input: z.object({ campaign_id: campaignId, character_id: characterId }),
    run: async (context, args) => {
      const character = await ownCharacter(context.db, campaign(args), args.character_id)
      const [stacks, stash] = await Promise.all([
        ownStacks(context.db, campaign(args), character.id),
        groupStash(context.db, campaign(args)),
      ])
      return {
        character: character.name,
        items: stacks.map((stack) => ({
          item_id: stack.item_id,
          name: stack.name,
          quantity: stack.quantity,
          equipped: stack.equipped,
          slot_kind: stack.slot_kind,
          category: stack.category,
          ...(stack.attunement ? { attunement: stack.attunement } : {}),
          ...(stack.unidentified ? { unidentified: true } : {}),
          ...(stack.studying ? { studying: true } : {}),
        })),
        stash,
      }
    },
  },
  {
    name: 'propose_item',
    title: 'Propose an item',
    toolset: 'player',
    write: true,
    description:
      "Proposes a new item for the member's character. The DM reviews it in Rytta, may change it and decides; nothing is added until then. The member can add a picture in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      character_id: characterId,
      ...itemDraft,
      quantity: z.number().int().min(1).max(99).default(1),
    }),
    target: (args) => `proposal:${String(args.name ?? '').slice(0, 60)}`,
    run: async (context, args) => {
      const character = await ownCharacter(context.db, campaign(args), args.character_id)
      const saved = await context.db.rpc('propose_item', {
        target_campaign: campaign(args),
        target_character: character.id,
        draft: draftOf(args),
        quantity: args.quantity ?? 1,
        request_id: context.action,
      })
      return { proposed: true, for: character.name, proposal: saved }
    },
  },
  {
    name: 'propose_item_change',
    title: 'Propose a change to an item',
    toolset: 'player',
    write: true,
    description:
      "Proposes a new version of an item the member's character carries (its name, description, rarity or properties). The DM reviews it in Rytta and decides.",
    input: z.object({ campaign_id: campaignId, item_id: itemId, ...itemDraft }),
    target: (args) => `item:${String(args.item_id)}`,
    run: async (context, args) => {
      await ownStack(context.db, campaign(args), String(args.item_id))
      const saved = await context.db.rpc('propose_item_change', {
        target_campaign: campaign(args),
        target_item: args.item_id,
        draft: draftOf(args),
        request_id: context.action,
      })
      return { proposed: true, proposal: saved }
    },
  },
  {
    name: 'update_my_sheet',
    title: 'Update my sheet',
    toolset: 'player',
    write: true,
    description:
      "Writes the prose of the member's own character sheet: appearance, notes, alignment, languages and proficiencies. Each field given replaces the old text entirely; read it first with my_character. Numbers, spells and features stay in Rytta's sheet editor.",
    input: z.object({
      campaign_id: campaignId,
      character_id: characterId,
      appearance: z.string().max(proseLimits.appearance).optional(),
      notes: z.string().max(proseLimits.notes).optional(),
      alignment: z.string().max(proseLimits.alignment).optional(),
      languages: z.string().max(proseLimits.languages).optional(),
      proficiencies: z.string().max(proseLimits.proficiencies).optional(),
    }),
    target: (args) => `sheet:${String(args.character_id ?? 'in-play')}`,
    run: updateSheet,
  },
  {
    name: 'equip_item',
    title: 'Equip an item',
    toolset: 'player',
    write: true,
    description:
      "Equips an item the member's character carries in a slot (main_hand, off_hand, body, head, wrists, ring_1 and so on). What was in the way goes back to the satchel (`put_away`): the old piece, or the shield when a two-handed weapon is equipped.",
    input: z.object({ campaign_id: campaignId, item_id: itemId, slot: z.enum(slots) }),
    target: (args) => `item:${String(args.item_id)}`,
    run: async (context, args) => {
      const { stack, character } = await ownStack(context.db, campaign(args), String(args.item_id))
      const worn = (await context.db.rpc('wear_item', {
        target_campaign: campaign(args),
        target_item: stack.item_id,
        expected_revision: stack.revision,
        target_slot: args.slot,
        request_id: context.action,
      })) as { away?: unknown[] } | null
      const away = (worn?.away ?? []).map(String)
      const names = away.length
        ? await context.db.select(
            'item_definitions',
            'id,name',
            { campaign_id: campaign(args) },
            2000,
          )
        : []
      // RYT-293: a curse that begins to act tells itself as its item is put on, and then it is another one.
      const now = (await ownStacks(context.db, campaign(args), character.id)).find(
        (one) =>
          one.item_id === String((worn as { item_id?: unknown } | null)?.item_id ?? stack.item_id),
      )
      return {
        equipped: stack.name,
        ...(now && now.name !== stack.name ? { turned_out_to_be: now.name } : {}),
        slot: args.slot,
        put_away: names.filter((row) => away.includes(String(row.id))).map((row) => row.name),
      }
    },
  },
  {
    name: 'attune_item',
    title: 'Attune to an item',
    toolset: 'player',
    write: true,
    description:
      "Changes the attunement of the member's character to a magic item they carry. `ask`: it waits, and is done when the group's next rest ends in Rytta or when the DM completes it; only one waits at a time, and no more than 3 items can be attuned. `cancel`: it no longer waits. `end`: the attunement ends and its magic stops.",
    input: z.object({
      campaign_id: campaignId,
      item_id: itemId,
      step: z.enum(['ask', 'cancel', 'end']),
    }),
    target: (args) => `item:${String(args.item_id)}`,
    run: async (context, args) => {
      const { stack } = await ownStack(context.db, campaign(args), String(args.item_id))
      await context.db.rpc('set_attunement', {
        target_campaign: campaign(args),
        target_item: stack.item_id,
        expected_revision: stack.revision,
        step: args.step,
        request_id: context.action,
      })
      const now = { ask: 'pending', cancel: 'needed', end: 'needed' } as const
      return { item: stack.name, attunement: now[args.step as keyof typeof now] }
    },
  },
  {
    name: 'unequip_item',
    title: 'Unequip an item',
    toolset: 'player',
    write: true,
    description: "Takes off an item the member's character has equipped.",
    input: z.object({ campaign_id: campaignId, item_id: itemId }),
    target: (args) => `item:${String(args.item_id)}`,
    run: async (context, args) => {
      const { stack } = await ownStack(context.db, campaign(args), String(args.item_id))
      await context.db.rpc('unequip_item', {
        target_campaign: campaign(args),
        target_item: stack.item_id,
        expected_revision: stack.revision,
        request_id: context.action,
      })
      return { unequipped: stack.name }
    },
  },
  {
    name: 'use_item',
    title: 'Use an item',
    toolset: 'player',
    write: true,
    sensitive: true,
    description:
      'Uses up some of a carried item (a potion, ammunition, rations). It waits for the member to approve it in Rytta.',
    input: z.object({
      campaign_id: campaignId,
      item_id: itemId,
      amount: z.number().int().min(1).max(999).default(1),
    }),
    target: (args) => `item:${String(args.item_id)}`,
    run: async (context, args) => {
      const { stack, character } = await ownStack(context.db, campaign(args), String(args.item_id))
      const amount = Number(args.amount ?? 1)
      if (amount > stack.quantity)
        throw new ToolError(`${character.name} carries only ${stack.quantity} × ${stack.name}.`)
      return queue(
        context,
        'use_item',
        {
          title: `${character.name} uses ${amount} × ${stack.name}`,
          lines: [{ label: stack.name, before: stack.quantity, after: stack.quantity - amount }],
        },
        { item: stack.item_id, expected_revision: stack.revision, amount },
      )
    },
  },
  {
    name: 'buy_from_shop',
    title: 'Buy from a shop',
    toolset: 'player',
    write: true,
    sensitive: true,
    description:
      "Buys from a shop for the member's character, using shop_id and listing_id from shops. It waits for the member to approve it in Rytta at the prices shown; if a price changes first, the purchase is refused. In a shop whose purchases wait for the DM, the DM decides after that.",
    input: z.object({
      campaign_id: campaignId,
      character_id: characterId,
      shop_id: z.string().uuid(),
      lines: z
        .array(
          z.object({ listing_id: z.string().uuid(), quantity: z.number().int().min(1).max(999) }),
        )
        .min(1)
        .max(20),
      note: z.string().max(500).optional().describe('A note the DM reads with the order.'),
    }),
    target: (args) => `shop:${String(args.shop_id)}`,
    run: buy,
  },
  {
    name: 'invite_trade',
    title: 'Invite to trade',
    toolset: 'player',
    write: true,
    sensitive: true,
    description:
      "Opens a trade between the member's character and a teammate's. It waits for the member to approve it in Rytta, and nothing changes hands until both confirm the exchange there.",
    input: z.object({
      campaign_id: campaignId,
      character_id: characterId,
      with_character_id: z.string().uuid().describe("The teammate's character id."),
    }),
    target: (args) => `trade:${String(args.with_character_id)}`,
    run: async (context, args) => {
      const character = await ownCharacter(context.db, campaign(args), args.character_id)
      const [partner] = await context.db.select(
        'characters',
        'id,name',
        { campaign_id: campaign(args), id: String(args.with_character_id) },
        1,
      )
      if (!partner || partner.id === character.id)
        throw new ToolError('That teammate is not in this campaign.')
      return queue(
        context,
        'invite_trade',
        {
          title: `${character.name} invites ${String(partner.name)} to trade`,
          lines: [],
          visible_to_players: true,
        },
        { from: character.id, to: String(partner.id) },
      )
    },
  },
  {
    name: 'request_rest',
    title: 'Request a rest',
    toolset: 'player',
    write: true,
    description:
      'Asks the DM for a short or long rest for the party. The DM decides in Rytta; each Player rolls their own hit dice there.',
    input: z.object({ campaign_id: campaignId, kind: z.enum(['short', 'long']) }),
    target: (args) => `rest:${String(args.kind)}`,
    run: async (context, args) => {
      const request = await context.db.rpc('request_rest', {
        target_campaign: campaign(args),
        rest_kind: args.kind,
        request_id: context.action,
      })
      return { requested: args.kind, request }
    },
  },
  {
    name: 'pending_change',
    title: 'Pending change',
    toolset: 'core',
    write: false,
    description:
      'Whether the member approved, rejected or has not yet decided a change that waited for approval, with its result.',
    input: z.object({ campaign_id: campaignId, pending_change: z.string().uuid() }),
    run: async (context, args) =>
      context.db.rpc('mcp_pending_status', {
        target_action: context.action,
        target_pending: args.pending_change,
      }),
  },
]
