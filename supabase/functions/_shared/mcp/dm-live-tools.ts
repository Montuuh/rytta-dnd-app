// RYT-236 (ADR 067, decision 5, D8 B): what a DM's own AI may do during play. Reading the fight,
// a character's state and the open proposals runs at once, and so does moving to the next turn;
// every change to gold, hit points, conditions, the level, a character's vitals and resources,
// items, shops and prices, every reveal and every deletion waits for the DM's approval in Rytta.
import * as z from 'zod'
import type { ToolContext, ToolDefinition } from './catalog.ts'
import { ToolError } from './core.ts'
import { queue } from './pending.ts'

const campaignId = z.string().uuid().describe('A campaign id from my_campaigns.')
const campaign = (args: Record<string, unknown>) => String(args.campaign_id)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const list = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : [])
const num = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback
const conditions = [
  'blinded',
  'charmed',
  'deafened',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
] as const
const money = z.number().positive().max(100000000).multipleOf(0.01)
const reason = z.string().min(1).max(200)

/** The fight as the DM sees it, or the one asked for. */
async function fight(context: ToolContext, campaignId: string, encounter: unknown) {
  const state = await context.db.rpc('get_combat_state', {
    target_campaign: campaignId,
    target_encounter: typeof encounter === 'string' ? encounter : null,
    as_table: false,
  })
  if (!isRecord(state) || !isRecord(state.encounter)) return null
  return state
}

/** A character of the campaign by id, with its name, read with the DM's own client. */
async function characterOf(context: ToolContext, campaignId: string, id: string) {
  const [row] = await context.db.select('characters', 'id,name', { campaign_id: campaignId, id }, 1)
  if (!row) throw new ToolError('No such character in this campaign.')
  return { id, name: String(row.name) }
}

/** The vitals and resources of a character, with the revisions a change needs. */
async function status(context: ToolContext, campaignId: string, characterId: string) {
  const character = await characterOf(context, campaignId, characterId)
  const [vitals] = await context.db.select(
    'character_vitals',
    'current_hp,temp_hp,hit_dice_spent,death_successes,death_failures,heroic_inspiration,conditions,slots_used,tracker_uses,revision',
    { campaign_id: campaignId, character_id: characterId },
    1,
  )
  const [resources] = await context.db.select(
    'character_resources',
    'gold,water_units,rations,exhaustion,revision',
    { campaign_id: campaignId, character_id: characterId },
    1,
  )
  const [sheet] = await context.db.select(
    'character_sheets',
    'level,max_hp,armor_class',
    { campaign_id: campaignId, character_id: characterId },
    1,
  )
  return { character, vitals: vitals ?? null, resources: resources ?? null, sheet: sheet ?? null }
}

/** Ids are compared in lower case, as the database stores them. */
const unique = (ids: string[]) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length
const goldLines = z
  .array(z.object({ character_id: z.string().uuid(), amount: money }))
  .min(1)
  .max(20)
  .refine((lines) => unique(lines.map((l) => l.character_id)), 'Each character once.')

async function namedLines(
  context: ToolContext,
  campaignId: string,
  lines: { character_id: string; amount: number }[],
  sign: 1 | -1,
) {
  const out = []
  for (const line of lines) {
    const { character, resources } = await status(context, campaignId, line.character_id)
    const before = num(resources?.gold, NaN)
    out.push({
      label: `Gold of ${character.name}`,
      before: Number.isFinite(before) ? before : null,
      after: Number.isFinite(before) ? Math.round((before + sign * line.amount) * 100) / 100 : null,
    })
  }
  return out
}

/**
 * RYT-293: what hides something is neither given nor sold from here, where whoever gets it would see what it is: the DM
 * chooses in Rytta what they see.
 */
async function openly(context: ToolContext, campaignId: string, item: string) {
  const [notes, [definition]] = await Promise.all([
    context.db.rpc('get_storeroom_notes', { target_campaign: campaignId }),
    context.db.select(
      'item_definitions',
      'id,properties',
      { campaign_id: campaignId, id: item },
      1,
    ),
  ])
  const faces = isRecord(notes) && isRecord(notes.faces) ? notes.faces : {}
  const face = faces[item]
  const properties = isRecord(definition?.properties) ? definition.properties : {}
  if ((isRecord(face) && face.hidden === true) || isRecord(properties.curse))
    throw new ToolError(
      'That item hides something from whoever gets it (it is unidentified or cursed). The DM gives or sells it in Rytta, where they choose what is seen of it.',
    )
}

export const liveTools: ToolDefinition[] = [
  {
    name: 'combat_details',
    title: 'Combat details',
    toolset: 'combat',
    write: false,
    description:
      'The current fight (or the encounter given) as the DM runs it: encounter_id, status, round, who acts, and every combatant with combatant_id, side, hit points, conditions and whether it is hidden. Use these ids with apply_hp, set_condition and next_turn.',
    input: z.object({ campaign_id: campaignId, encounter_id: z.string().uuid().optional() }),
    run: async (context, args) => {
      const state = await fight(context, campaign(args), args.encounter_id)
      if (!state) return { fight: null }
      const encounter = state.encounter as Record<string, unknown>
      return {
        encounter_id: encounter.id,
        name: encounter.name,
        status: encounter.status,
        round: encounter.round,
        active_combatant: encounter.active_combatant ?? null,
        combatants: list(state.combatants).map((c) => ({
          combatant_id: c.id,
          name: c.name,
          side: c.side,
          initiative: c.initiative ?? null,
          hp: isRecord(c.hp) ? `${String(c.hp.current)}/${String(c.hp.max)}` : null,
          temp_hp: isRecord(c.hp) ? (c.hp.temp ?? null) : null,
          conditions: c.conditions ?? [],
          hidden: c.hidden === true,
          defeated: c.defeated === true,
        })),
      }
    },
  },
  {
    name: 'next_turn',
    title: 'Next turn',
    toolset: 'combat',
    write: true,
    description: 'Moves the active fight to the next combatant (or back one with direction -1).',
    input: z.object({
      campaign_id: campaignId,
      encounter_id: z.string().uuid(),
      direction: z.union([z.literal(1), z.literal(-1)]).default(1),
    }),
    target: (args) => `encounter:${String(args.encounter_id)}`,
    run: async (context, args) => {
      const state = await fight(context, campaign(args), args.encounter_id)
      if (!state) throw new ToolError('That encounter is not running.')
      const result = await context.db.rpc('advance_turn', {
        target_campaign: campaign(args),
        target_encounter: args.encounter_id,
        direction: args.direction ?? 1,
        expected_active: (state.encounter as Record<string, unknown>).active_combatant ?? null,
        request_id: context.action,
      })
      return { moved: true, encounter: result }
    },
  },
  {
    name: 'apply_hp',
    title: 'Damage or heal',
    toolset: 'combat',
    write: true,
    sensitive: true,
    description:
      'Damages, heals or gives temporary hit points to combatants of a running fight (ids from combat_details). It waits for the DM to approve it in Rytta.',
    input: z.object({
      campaign_id: campaignId,
      encounter_id: z.string().uuid(),
      mode: z.enum(['damage', 'heal', 'temp']),
      hits: z
        .array(
          z.object({
            combatant_id: z.string().uuid(),
            amount: z.number().int().min(0).max(9999),
          }),
        )
        .min(1)
        .max(30)
        .refine((hits) => unique(hits.map((h) => h.combatant_id)), 'Each combatant once.'),
    }),
    target: (args) => `encounter:${String(args.encounter_id)}`,
    run: async (context, args) => {
      const state = await fight(context, campaign(args), args.encounter_id)
      if (!state) throw new ToolError('That encounter is not running.')
      const known = new Map(list(state.combatants).map((c) => [String(c.id), c]))
      const hits = args.hits as { combatant_id: string; amount: number }[]
      const lines = hits.map((hit) => {
        const combatant = known.get(hit.combatant_id)
        if (!combatant) throw new ToolError('One of the combatants is not in that fight.')
        const hp = isRecord(combatant.hp) ? combatant.hp : null
        const current = hp ? num(hp.current) : null
        const after =
          current === null
            ? null
            : args.mode === 'damage'
              ? Math.max(0, current - hit.amount)
              : args.mode === 'heal'
                ? Math.min(num(hp?.max, current + hit.amount), current + hit.amount)
                : current
        return {
          label: `${String(combatant.name)} (${String(args.mode)} ${hit.amount})`,
          before: current,
          after,
        }
      })
      return queue(
        context,
        'apply_hp',
        { title: `${String(args.mode)} in the fight`, lines, visible_to_players: true },
        {
          encounter: args.encounter_id,
          mode: args.mode,
          hits: hits.map((h) => ({ combatant_id: h.combatant_id.toLowerCase(), amount: h.amount })),
        },
      )
    },
  },
  {
    name: 'set_condition',
    title: 'Set a condition',
    toolset: 'combat',
    write: true,
    sensitive: true,
    description:
      'Adds or removes a condition on a combatant of a running fight. It waits for the DM to approve it in Rytta.',
    input: z.object({
      campaign_id: campaignId,
      combatant_id: z.string().uuid(),
      condition: z.enum(conditions),
      enabled: z.boolean(),
    }),
    target: (args) => `combatant:${String(args.combatant_id)}`,
    run: async (context, args) =>
      queue(
        context,
        'set_condition',
        {
          title: `${args.enabled ? 'Add' : 'Remove'} ${String(args.condition)}`,
          lines: [{ label: String(args.condition), after: args.enabled ? 'on' : 'off' }],
          visible_to_players: true,
        },
        { combatant: args.combatant_id, condition: args.condition, enabled: args.enabled },
      ),
  },
  {
    name: 'character_status',
    title: 'Character status',
    toolset: 'characters',
    write: false,
    description:
      "A character's level, hit points, conditions, gold, water, rations and exhaustion as the DM sees them.",
    input: z.object({ campaign_id: campaignId, character_id: z.string().uuid() }),
    run: async (context, args) => {
      const s = await status(context, campaign(args), String(args.character_id))
      return {
        character: s.character.name,
        level: s.sheet?.level ?? null,
        max_hp: s.sheet?.max_hp ?? null,
        armor_class: s.sheet?.armor_class ?? null,
        current_hp: s.vitals?.current_hp ?? null,
        temp_hp: s.vitals?.temp_hp ?? null,
        conditions: s.vitals?.conditions ?? [],
        gold: s.resources?.gold ?? null,
        water: s.resources?.water_units ?? null,
        rations: s.resources?.rations ?? null,
        exhaustion: s.resources?.exhaustion ?? null,
      }
    },
  },
  {
    name: 'set_character_hp',
    title: "Set a character's hit points",
    toolset: 'characters',
    write: true,
    sensitive: true,
    description:
      "Sets a character's current and temporary hit points and conditions outside a fight. It waits for the DM to approve it in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      character_id: z.string().uuid(),
      current_hp: z.number().int().min(0).max(9999).optional(),
      temp_hp: z.number().int().min(0).max(9999).optional(),
      conditions: z.array(z.enum(conditions)).max(14).optional(),
    }),
    target: (args) => `character:${String(args.character_id)}`,
    run: async (context, args) => {
      const s = await status(context, campaign(args), String(args.character_id))
      if (!s.vitals || !s.sheet) throw new ToolError('This character has no sheet yet.')
      const v = s.vitals
      const current = typeof args.current_hp === 'number' ? args.current_hp : num(v.current_hp)
      if (current > num(s.sheet.max_hp))
        throw new ToolError(`Hit points cannot pass ${String(s.sheet.max_hp)}.`)
      const next = {
        current_hp: current,
        temp_hp: typeof args.temp_hp === 'number' ? args.temp_hp : num(v.temp_hp),
        conditions: Array.isArray(args.conditions) ? args.conditions : (v.conditions ?? []),
      }
      return queue(
        context,
        'set_vitals',
        {
          title: `Hit points of ${s.character.name}`,
          lines: [
            { label: 'Hit points', before: num(v.current_hp), after: next.current_hp },
            { label: 'Temporary hit points', before: num(v.temp_hp), after: next.temp_hp },
            {
              label: 'Conditions',
              before: (v.conditions as string[] | null)?.join(', ') ?? '',
              after: (next.conditions as string[]).join(', '),
            },
          ],
          visible_to_players: true,
        },
        {
          character: s.character.id,
          expected_revision: num(v.revision),
          current_hp: next.current_hp,
          temp_hp: next.temp_hp,
          hit_dice_spent: num(v.hit_dice_spent),
          death_successes: num(v.death_successes),
          death_failures: num(v.death_failures),
          heroic_inspiration: v.heroic_inspiration === true,
          conditions: next.conditions,
          slots_used: Array.isArray(v.slots_used) ? v.slots_used : [0, 0, 0, 0, 0, 0, 0, 0, 0],
          tracker_uses: isRecord(v.tracker_uses) ? v.tracker_uses : {},
        },
      )
    },
  },
  {
    name: 'set_resources',
    title: "Set a character's supplies",
    toolset: 'characters',
    write: true,
    sensitive: true,
    description:
      "Sets a character's water, rations and exhaustion (gold moves with give_gold and charge_gold). It waits for the DM to approve it in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      character_id: z.string().uuid(),
      water: z.number().int().min(0).max(999).optional(),
      rations: z.number().int().min(0).max(999).optional(),
      exhaustion: z.number().int().min(0).max(6).optional(),
    }),
    target: (args) => `character:${String(args.character_id)}`,
    run: async (context, args) => {
      const s = await status(context, campaign(args), String(args.character_id))
      const r = s.resources
      if (!r) throw new ToolError('This character has no resources yet.')
      const next = {
        water: typeof args.water === 'number' ? args.water : num(r.water_units),
        rations: typeof args.rations === 'number' ? args.rations : num(r.rations),
        exhaustion: typeof args.exhaustion === 'number' ? args.exhaustion : num(r.exhaustion),
      }
      return queue(
        context,
        'set_resources',
        {
          title: `Supplies of ${s.character.name}`,
          lines: [
            { label: 'Water', before: num(r.water_units), after: next.water },
            { label: 'Rations', before: num(r.rations), after: next.rations },
            { label: 'Exhaustion', before: num(r.exhaustion), after: next.exhaustion },
          ],
          visible_to_players: true,
        },
        {
          character: s.character.id,
          expected_revision: num(r.revision),
          gold: num(r.gold),
          ...next,
          reason: null,
        },
      )
    },
  },
  {
    name: 'set_party_level',
    title: 'Set the party level',
    toolset: 'characters',
    write: true,
    sensitive: true,
    description:
      'Sets the party level (each Player then levels up in Rytta), or clears it with null. It waits for the DM to approve it in Rytta.',
    input: z.object({
      campaign_id: campaignId,
      level: z.number().int().min(1).max(20).nullable(),
    }),
    target: () => 'party_level',
    run: async (context, args) =>
      queue(
        context,
        'party_level',
        {
          title:
            args.level === null ? 'Clear the party level' : `Party level ${String(args.level)}`,
          lines: [],
          visible_to_players: true,
        },
        { level: args.level },
      ),
  },
  {
    name: 'give_gold',
    title: 'Give gold',
    toolset: 'economy',
    write: true,
    sensitive: true,
    description:
      'Gives gold to characters, each their own amount, with a reason the journal keeps. It waits for the DM to approve it in Rytta.',
    input: z.object({ campaign_id: campaignId, lines: goldLines, reason }),
    target: () => 'gold:give',
    run: async (context, args) => {
      const lines = args.lines as { character_id: string; amount: number }[]
      return queue(
        context,
        'give_gold',
        {
          title: `Give gold: ${String(args.reason)}`,
          lines: await namedLines(context, campaign(args), lines, 1),
          visible_to_players: true,
        },
        { payload: { split: 'each', lines, reason: args.reason } },
      )
    },
  },
  {
    name: 'charge_gold',
    title: 'Charge gold',
    toolset: 'economy',
    write: true,
    sensitive: true,
    description:
      'Takes gold from characters, each their own amount, with a reason. All or nothing. It waits for the DM to approve it in Rytta.',
    input: z.object({ campaign_id: campaignId, lines: goldLines, reason }),
    target: () => 'gold:charge',
    run: async (context, args) => {
      const lines = args.lines as { character_id: string; amount: number }[]
      return queue(
        context,
        'charge_gold',
        {
          title: `Charge gold: ${String(args.reason)}`,
          lines: await namedLines(context, campaign(args), lines, -1),
          visible_to_players: true,
        },
        { payload: { lines, reason: args.reason } },
      )
    },
  },
  {
    name: 'undo_gold',
    title: 'Undo a gold change',
    toolset: 'economy',
    write: true,
    sensitive: true,
    description:
      'Reverses a gold award or charge by its group_id (from the result of an approved give_gold or charge_gold). It waits for the DM to approve it in Rytta.',
    input: z.object({ campaign_id: campaignId, group_id: z.string().uuid() }),
    target: (args) => `gold:${String(args.group_id)}`,
    run: async (context, args) =>
      queue(
        context,
        'undo_gold',
        { title: 'Undo a gold change', lines: [], visible_to_players: true },
        { group: args.group_id },
      ),
  },
  {
    name: 'create_shop',
    title: 'Create a shop',
    toolset: 'economy',
    write: true,
    sensitive: true,
    description:
      'Creates a shop, hidden or open to the party, selling at once or with the DM approving each purchase. It waits for the DM to approve it in Rytta. Existing shops are edited in Rytta.',
    input: z.object({
      campaign_id: campaignId,
      name: z.string().min(1).max(80),
      description: z.string().max(2000).default(''),
      visibility: z.enum(['hidden', 'party']).default('hidden'),
      mode: z.enum(['auto', 'approval']).default('auto'),
      resale_percent: z.number().int().min(0).max(100).default(50),
    }),
    target: (args) => `shop:${String(args.name)}`.slice(0, 120),
    run: async (context, args) =>
      queue(
        context,
        'save_shop',
        {
          title: `New shop: ${String(args.name)}`,
          lines: [{ label: String(args.visibility), after: String(args.mode) }],
          visible_to_players: args.visibility === 'party',
        },
        {
          definition: {
            name: args.name,
            description: args.description,
            visibility: args.visibility,
            mode: args.mode,
            resale_percent: args.resale_percent,
            is_open: true,
            access: [],
          },
        },
      ),
  },
  {
    name: 'sell_in_shop',
    title: 'Sell an item in a shop',
    toolset: 'economy',
    write: true,
    sensitive: true,
    description:
      "Puts an item of the storeroom on sale in a shop (shop_id from shops, item_id from search_items), at a price in gold or the item's value, with an optional stock. It waits for the DM to approve it in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      shop_id: z.string().uuid(),
      item_id: z.string().uuid(),
      price: money.optional(),
      stock: z.number().int().min(0).max(9999).nullable().default(null),
    }),
    target: (args) => `shop:${String(args.shop_id)}`,
    run: async (context, args) => {
      const [item] = await context.db.select(
        'item_definitions',
        'id,name,value_gp',
        { campaign_id: campaign(args), id: String(args.item_id) },
        1,
      )
      if (!item) throw new ToolError('No such item in the storeroom.')
      await openly(context, campaign(args), String(args.item_id))
      const price = typeof args.price === 'number' ? args.price : item.value_gp
      if (typeof price !== 'number' || price <= 0)
        throw new ToolError('This item has no value: give it a price.')
      return queue(
        context,
        'save_listing',
        {
          title: `Sell ${String(item.name)} in a shop`,
          lines: [{ label: String(item.name), after: `${price} gp` }],
          visible_to_players: true,
        },
        {
          shop: args.shop_id,
          definition: {
            definition_id: args.item_id,
            price,
            stock: args.stock,
            visibility: 'shop',
            access: [],
          },
        },
      )
    },
  },
  {
    name: 'start_market_event',
    title: 'Start a market event',
    toolset: 'economy',
    write: true,
    sensitive: true,
    description:
      'Raises or lowers prices by a percent in some item categories of some shops (a festival, a shortage). It waits for the DM to approve it in Rytta.',
    input: z.object({
      campaign_id: campaignId,
      name: z.string().min(1).max(80),
      player_line: z.string().max(160).nullable().default(null),
      percent: z
        .number()
        .int()
        .min(-75)
        .max(300)
        .refine((p) => p !== 0),
      categories: z
        .array(
          z.enum([
            'weapon',
            'armor',
            'shield',
            'gear',
            'consumable',
            'ammo',
            'tool',
            'treasure',
            'quest',
          ]),
        )
        .min(1)
        .max(9)
        .refine((c) => new Set(c).size === c.length, 'Each category once.'),
      shop_ids: z.array(z.string().uuid()).min(1).max(100).refine(unique, 'Each shop once.'),
    }),
    target: (args) => `market:${String(args.name)}`.slice(0, 120),
    run: async (context, args) =>
      queue(
        context,
        'market_event',
        {
          title: `Market event: ${String(args.name)}`,
          lines: [
            { label: (args.categories as string[]).join(', '), after: `${String(args.percent)}%` },
          ],
          visible_to_players: true,
        },
        {
          event: crypto.randomUUID(),
          payload: {
            name: args.name,
            player_line: args.player_line,
            percent: args.percent,
            categories: args.categories,
            shop_ids: args.shop_ids,
          },
        },
      ),
  },
  {
    name: 'item_proposals',
    title: 'Item proposals',
    toolset: 'items',
    write: false,
    description:
      'The open item proposals of the Players: proposal_id, revision, who proposed it, for which character and the item proposed.',
    input: z.object({ campaign_id: campaignId }),
    run: async (context, args) => ({
      proposals: list(
        await context.db.rpc('list_item_proposals', {
          target_campaign: campaign(args),
          target_character: null,
          include_closed: false,
        }),
      ),
    }),
  },
  {
    name: 'resolve_proposal',
    title: 'Accept or reject a proposal',
    toolset: 'items',
    write: true,
    sensitive: true,
    description:
      "Accepts a Player's item proposal as proposed (the item joins the storeroom and the character), or rejects it with a note. It waits for the DM to approve it in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      proposal_id: z.string().uuid(),
      resolution: z.enum(['accept', 'reject']),
      quantity: z.number().int().min(1).max(1000).optional(),
      note: z.string().max(500).default(''),
    }),
    target: (args) => `proposal:${String(args.proposal_id)}`,
    run: async (context, args) => {
      const proposal = list(
        await context.db.rpc('list_item_proposals', {
          target_campaign: campaign(args),
          target_character: null,
          include_closed: false,
        }),
      ).find((p) => String(p.id).toLowerCase() === String(args.proposal_id).toLowerCase())
      if (!proposal) throw new ToolError('No such open proposal in this campaign.')
      return queue(
        context,
        'resolve_proposal',
        {
          title: `${args.resolution === 'accept' ? 'Accept' : 'Reject'} an item proposal`,
          lines: args.note ? [{ label: `Note: ${String(args.note)}` }] : [],
          visible_to_players: true,
        },
        {
          proposal: args.proposal_id,
          resolution: args.resolution,
          quantity: args.resolution === 'accept' ? (args.quantity ?? 1) : null,
          note: args.note,
          expected_revision: num(proposal.revision),
        },
      )
    },
  },
  {
    name: 'give_item',
    title: 'Give an item',
    toolset: 'items',
    write: true,
    sensitive: true,
    description:
      'Gives an item of the storeroom (item_id from search_items) to a character. It waits for the DM to approve it in Rytta.',
    input: z.object({
      campaign_id: campaignId,
      character_id: z.string().uuid(),
      item_id: z.string().uuid(),
      amount: z.number().int().min(1).max(1000).default(1),
    }),
    target: (args) => `character:${String(args.character_id)}`,
    run: async (context, args) => {
      const character = await characterOf(context, campaign(args), String(args.character_id))
      await openly(context, campaign(args), String(args.item_id))
      return queue(
        context,
        'grant_item',
        {
          title: `Give ${String(args.amount ?? 1)} item(s) to ${character.name}`,
          lines: [{ label: String(args.item_id), after: Number(args.amount ?? 1) }],
          visible_to_players: true,
        },
        { character: character.id, definition: args.item_id, amount: args.amount ?? 1 },
      )
    },
  },
  {
    name: 'remove_item',
    title: 'Remove an item',
    toolset: 'items',
    write: true,
    sensitive: true,
    description:
      "Takes some of a carried item away from a character (the stack's item_id). It waits for the DM to approve it in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      item_id: z.string().uuid(),
      amount: z.number().int().min(1).max(1000).default(1),
    }),
    target: (args) => `item:${String(args.item_id)}`,
    run: async (context, args) => {
      const [stack] = await context.db.select(
        'inventory_items',
        'id,quantity,revision',
        { campaign_id: campaign(args), id: String(args.item_id) },
        1,
      )
      if (!stack) throw new ToolError('No such carried item in this campaign.')
      const amount = Number(args.amount ?? 1)
      return queue(
        context,
        'remove_item',
        {
          title: `Remove ${amount} carried item(s)`,
          lines: [
            { label: 'Quantity', before: num(stack.quantity), after: num(stack.quantity) - amount },
          ],
          visible_to_players: true,
        },
        { item: args.item_id, expected_revision: num(stack.revision), amount },
      )
    },
  },
  {
    name: 'archive_item',
    title: 'Archive an item',
    toolset: 'items',
    write: true,
    sensitive: true,
    description:
      'Takes an item out of the storeroom and its shops (carried copies stay). It waits for the DM to approve it in Rytta.',
    input: z.object({
      campaign_id: campaignId,
      item_id: z.string().uuid(),
    }),
    target: (args) => `item:${String(args.item_id)}`,
    run: async (context, args) => {
      const [item] = await context.db.select(
        'item_definitions',
        'id,name,revision,archived',
        { campaign_id: campaign(args), id: String(args.item_id) },
        1,
      )
      if (!item || item.archived) throw new ToolError('No such item in the storeroom.')
      return queue(
        context,
        'archive_item',
        { title: `Archive ${String(item.name)}`, lines: [], visible_to_players: true },
        { definition: args.item_id, expected_revision: num(item.revision) },
      )
    },
  },
  {
    name: 'reveal_quest',
    title: 'Reveal a quest',
    toolset: 'reveal',
    write: true,
    sensitive: true,
    description:
      'Publishes a draft quest to the Players, and optionally shows some of its hidden objectives (their ids from quests). It waits for the DM to approve it in Rytta.',
    input: z.object({
      campaign_id: campaignId,
      quest_id: z.string().uuid(),
      show_objectives: z.array(z.string().uuid()).max(20).default([]),
    }),
    target: (args) => `quest:${String(args.quest_id)}`,
    run: async (context, args) => {
      const journal = await context.db.rpc('list_quests', { target_campaign: campaign(args) })
      const quest = (isRecord(journal) ? list(journal.quests) : []).find(
        (q) => q.id === args.quest_id,
      )
      if (!quest) throw new ToolError('No such quest in the journal.')
      const show = new Set(args.show_objectives as string[])
      const objectives = list(quest.objectives).map((o) => ({
        id: o.id,
        body: o.body,
        visible: o.visible !== false || show.has(String(o.id)),
        done: o.done === true,
      }))
      return queue(
        context,
        'reveal_quest',
        {
          title: `Reveal the quest "${String(quest.title)}"`,
          lines: objectives.filter((o) => o.visible).map((o) => ({ label: String(o.body) })),
          visible_to_players: true,
        },
        {
          quest: quest.id,
          expected_revision: num(quest.revision),
          payload: {
            title: quest.title,
            summary: quest.summary ?? '',
            status: quest.status,
            published: true,
            note: typeof quest.note === 'string' ? quest.note : '',
            objectives,
          },
        },
      )
    },
  },
  {
    name: 'reveal_person',
    title: 'Reveal a person',
    toolset: 'reveal',
    write: true,
    sensitive: true,
    description:
      'Shows a DM-only person of the chronicle to the Players (person_id from chronicle_cast). It waits for the DM to approve it in Rytta.',
    input: z.object({ campaign_id: campaignId, person_id: z.string().uuid() }),
    target: (args) => `person:${String(args.person_id)}`,
    run: async (context, args) => {
      const chronicles = await context.db.rpc('get_chronicles', { target_campaign: campaign(args) })
      const person = (isRecord(chronicles) ? list(chronicles.people) : []).find(
        (p) => p.id === args.person_id,
      )
      if (!person) throw new ToolError('No such person in the chronicle.')
      return queue(
        context,
        'reveal_person',
        {
          title: `Reveal "${String(person.name)}" to the Players`,
          lines: [{ label: String(person.role ?? '') }],
          visible_to_players: true,
        },
        {
          person: person.id,
          expected_revision: num(person.revision),
          payload: {
            name: person.name,
            aliases: Array.isArray(person.aliases) ? person.aliases : [],
            role: person.role ?? '',
            description: person.description ?? '',
            faction: person.faction ?? '',
            place: person.place ?? '',
            played_by: person.played_by ?? '',
            shape: person.shape ?? 'circle',
            size: person.size ?? 2,
            first_episode: person.first_episode ?? null,
            dm_only: false,
          },
        },
      )
    },
  },
  {
    name: 'delete_encounter',
    title: 'Delete an encounter',
    toolset: 'encounters',
    write: true,
    sensitive: true,
    description:
      'Deletes an encounter that is not running. It cannot be undone. It waits for the DM to approve it in Rytta.',
    input: z.object({ campaign_id: campaignId, encounter_id: z.string().uuid() }),
    target: (args) => `encounter:${String(args.encounter_id)}`,
    run: async (context, args) => {
      const [encounter] = await context.db.select(
        'encounters',
        'id,name,status,revision',
        { campaign_id: campaign(args), id: String(args.encounter_id) },
        1,
      )
      if (!encounter) throw new ToolError('No such encounter in this campaign.')
      if (encounter.status === 'initiative' || encounter.status === 'active')
        throw new ToolError('That encounter is running; end it first.')
      return queue(
        context,
        'delete_encounter',
        { title: `Delete ${String(encounter.name)}`, lines: [], note: 'This cannot be undone.' },
        { encounter: args.encounter_id, expected_revision: num(encounter.revision) },
      )
    },
  },
  {
    name: 'delete_quest',
    title: 'Delete a quest',
    toolset: 'story',
    write: true,
    sensitive: true,
    description:
      'Deletes a quest of the journal (quest_id from quests). It cannot be undone. It waits for the DM to approve it in Rytta.',
    input: z.object({ campaign_id: campaignId, quest_id: z.string().uuid() }),
    target: (args) => `quest:${String(args.quest_id)}`,
    run: async (context, args) => {
      const journal = await context.db.rpc('list_quests', { target_campaign: campaign(args) })
      const quest = (isRecord(journal) ? list(journal.quests) : []).find(
        (q) => String(q.id).toLowerCase() === String(args.quest_id).toLowerCase(),
      )
      if (!quest) throw new ToolError('No such quest in the journal.')
      return queue(
        context,
        'delete_quest',
        {
          title: `Delete the quest "${String(quest.title)}"`,
          lines: [],
          note: 'This cannot be undone.',
          visible_to_players: quest.published === true,
        },
        { quest: args.quest_id, expected_revision: num(quest.revision) },
      )
    },
  },
  {
    name: 'delete_glossary_entry',
    title: 'Delete a homebrew rule',
    toolset: 'homebrew',
    write: true,
    sensitive: true,
    description:
      'Deletes an entry of the campaign glossary (entry_id from rules_lookup). It cannot be undone. It waits for the DM to approve it in Rytta.',
    input: z.object({ campaign_id: campaignId, entry_id: z.string().uuid() }),
    target: (args) => `glossary:${String(args.entry_id)}`,
    run: async (context, args) => {
      const [entry] = await context.db.select(
        'glossary_entries',
        'id,name,revision',
        { campaign_id: campaign(args), id: String(args.entry_id) },
        1,
      )
      if (!entry) throw new ToolError('No such entry in the campaign glossary.')
      return queue(
        context,
        'delete_glossary',
        {
          title: `Delete the glossary entry "${String(entry.name)}"`,
          lines: [],
          note: 'This cannot be undone.',
          visible_to_players: true,
        },
        { entry: args.entry_id, expected_revision: num(entry.revision) },
      )
    },
  },
]
