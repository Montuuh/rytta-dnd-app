// RYT-192 to RYT-194, RYT-199 (ADR 062, decision 3): Rytta's read-only tools. The function runs
// them with the caller's session, so PostgreSQL RLS and the role-aware functions decide what each
// one returns: a Player's question can never reach DM-only data. No tool writes. Runtime-free:
// the Deno entry passes a `Db` built on the caller's client, and unit tests pass a fake.

export type ToolName =
  | 'party'
  | 'search_creatures'
  | 'search_entries'
  | 'campaign_items'
  | 'quests'
  | 'my_character'
  | 'party_sheets'
  | 'campaign'
  | 'shops'
  | 'combat'

/** The caller's database: RPCs and RLS-scoped selects in the function's schema. */
export interface Db {
  rpc(name: string, args: Record<string, unknown>): Promise<unknown>
  select(
    table: string,
    columns: string,
    filters: Record<string, string | boolean>,
    limit?: number,
  ): Promise<Record<string, unknown>[]>
  /** The caller's account id. */
  user: string
}

export interface ToolScope {
  db: Db
  campaignId: string
  language: 'es' | 'en'
}

/** One tool result is cut to this many characters (about 4,000 tokens) before the model reads it. */
export const TOOL_RESULT_CHARS = 14_000
/** Input tokens a tool turn may add, for the reservation. */
export const TOOL_TURN_TOKENS = 12_000

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
/** Lowercase without accents, for matching names in either language. */
export const fold = (value: string) =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

const crNumber = (cr: unknown): number | null => {
  const value = text(cr) || (typeof cr === 'number' ? String(cr) : '')
  if (!value) return null
  if (value.includes('/')) {
    const [a, b] = value.split('/').map(Number)
    return a && b ? a / b : null
  }
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

const definitions: Record<
  ToolName,
  { description: string; input_schema: Record<string, unknown> }
> = {
  party: {
    description:
      "The campaign's player characters in play: name, class and level, and hit points, armor class and conditions of those whose player shares them. Use it for questions about the party and to size what you write for it.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  search_creatures: {
    description:
      "Creatures this campaign can use: its content packs (the SRD included) and the DM's own creatures. Returns each creature's `ref` (use it exactly to name a creature), names, CR and type. Filter by words of the name or type and by a CR range.",
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words of the name or the type; empty lists all.' },
        cr_min: { type: 'number' },
        cr_max: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  search_entries: {
    description:
      "Spells, class features, feats, rules, conditions and the campaign's homebrew, from the campaign's content packs. Returns ids and names; with `detail: true`, the text of the best matches too.",
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words of the name, in English or Spanish.' },
        kind: {
          type: 'string',
          description: 'Optional kind: spell, feature, feat, rule, condition, action and so on.',
        },
        detail: { type: 'boolean' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  campaign_items: {
    description:
      'Items of the campaign the asker can see: id, name, category, rarity, a short description and, when known, the value in gold. Filter by words of the name. Use these ids for shop stock and loot.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      additionalProperties: false,
    },
  },
  quests: {
    description:
      "The campaign's quest journal as the asker sees it: title, state, summary and objectives.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  campaign: {
    description:
      'The campaign itself: name, description, party level, the recap of the last session the DM shared and the next session (day, hour and which characters come), and the stash, what the group keeps together: its gold and its things. Something nobody carries may be there.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  shops: {
    description:
      'The shops the asking member can visit: name, whether they are open, and what they sell with prices and stock.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  combat: {
    description:
      'The current fight as the asker sees it at the table: round, turn order, and each combatant with its side and the health it shows.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  my_character: {
    description:
      "The asking member's own characters in this campaign: sheet (class, level, abilities, spells, features), current hit points, conditions and inventory with what each item is (category such as weapon, armor or tool, rarity, damage, armor class, properties and description). Never anyone else's.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  party_sheets: {
    description:
      "The sheets of the party's characters in play. The asker's own characters (every character for the DM) come in full: class, subclass, species, level, ability scores, saves, skills, spells, features, resources, hit points, armor class, conditions and inventory with category, rarity, equipped slot and game properties. A teammate's sheet is basic (basic: true): class, subclass, species, level, ability scores, maximum hit points and armor class, plus current hit points and conditions only when their player shares them; never their inventory, spells or features. Name one character to read its features and item descriptions in full; without a name every full sheet comes with short feature texts and only magic items carry a short description.",
    input_schema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Words of one character name; empty reads the whole party.',
        },
      },
      additionalProperties: false,
    },
  },
}

/** The provider's tool definitions for the names an assistant uses. */
export const toolDefinitions = (names: readonly ToolName[]) =>
  names.map((name) => ({ name, ...definitions[name] }))

export const isToolName = (name: string): name is ToolName => name in definitions

/** Cuts a result to the limit and says so, so the model knows the list goes on. */
export function clip(value: unknown): string {
  const json = JSON.stringify(value)
  if (json.length <= TOOL_RESULT_CHARS) return json
  return `${json.slice(0, TOOL_RESULT_CHARS)}… (cut: ask for something narrower)`
}

type Pack = {
  id: string
  ref?: string
  srd?: boolean
  version: number
  enabled?: boolean
  hidden?: string[]
  category?: string
}
const packs = (value: unknown): Pack[] =>
  (Array.isArray(value) ? value : []).filter(
    (pack): pack is Pack =>
      isRecord(pack) &&
      typeof pack.id === 'string' &&
      typeof pack.version === 'number' &&
      pack.enabled !== false,
  )

async function party(scope: ToolScope) {
  const rows = await scope.db.rpc('get_party_overview', { target_campaign: scope.campaignId })
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => isRecord(row) && row.is_assigned)
    .map((row) => ({
      name: row.name,
      class: row.class_label ?? row.class_key,
      level: row.level,
      // Null unless the asker is the DM, owns the character or its player shares it live.
      ...(typeof row.current_hp === 'number'
        ? {
            hp: `${row.current_hp}/${row.max_hp}${row.temp_hp ? ` (+${row.temp_hp})` : ''}`,
            armor_class: row.armor_class,
            conditions: row.conditions,
            ...(row.concentration ? { concentration: row.concentration } : {}),
          }
        : {}),
    }))
}

async function searchCreatures(scope: ToolScope, input: Record<string, unknown>) {
  const query = fold(text(input.query))
  const min = typeof input.cr_min === 'number' ? input.cr_min : -1
  const max = typeof input.cr_max === 'number' ? input.cr_max : 99
  const words = query.split(/\s+/).filter(Boolean)
  const found: { ref: string; name: string; cr: string; type: string; source: string }[] = []
  const matches = (name: string, type: string, cr: unknown) => {
    const value = crNumber(cr)
    if (value === null || value < min || value > max) return false
    const haystack = fold(`${name} ${type}`)
    return words.every((word) => haystack.includes(word))
  }
  for (const pack of packs(
    await scope.db.rpc('get_campaign_creature_packs', { target_campaign: scope.campaignId }),
  )) {
    const index = await scope.db.rpc('get_campaign_creature_pack', {
      target_campaign: scope.campaignId,
      target_pack: pack.id,
      at_version: pack.version,
      part: 'index',
    })
    const rows = isRecord(index) && Array.isArray(index.rows) ? index.rows : []
    const hidden = new Set(pack.hidden ?? [])
    for (const row of rows) {
      if (!isRecord(row) || typeof row.id !== 'string' || hidden.has(row.id)) continue
      const name =
        (scope.language === 'es'
          ? text(row.name_es) || text(row.es)
          : text(row.name_en) || text(row.en)) ||
        text(row.name_en) ||
        text(row.name_es)
      if (!name || !matches(`${name} ${text(row.name_en)}`, text(row.type), row.cr)) continue
      found.push({
        ref: pack.srd ? row.id : `${pack.ref}--${row.id}`,
        name,
        cr: text(row.cr) || String(row.cr),
        type: text(row.type),
        source: 'pack',
      })
    }
  }
  const templates = await scope.db.rpc('list_combatant_templates', {
    target_campaign: scope.campaignId,
  })
  for (const template of Array.isArray(templates) ? templates : []) {
    if (!isRecord(template) || typeof template.id !== 'string') continue
    const block = isRecord(template.data) ? template.data : {}
    const cr = block.cr ?? template.cr
    const name = text(template.name)
    if (!name || !matches(name, text(block.type), cr ?? 0)) continue
    found.push({
      ref: `template:${template.id}`,
      name,
      cr: String(cr ?? ''),
      type: text(block.type),
      source: 'homebrew',
    })
  }
  return { total: found.length, creatures: found.slice(0, 60) }
}

const blocksText = (blocks: unknown): string =>
  (Array.isArray(blocks) ? blocks : [])
    .map((block) => {
      if (!isRecord(block)) return ''
      if (block.t === 'p')
        return `${text(block.lead) ? `${text(block.lead)} ` : ''}${text(block.x)}`
      if (block.t === 'ul' && Array.isArray(block.items))
        return block.items.map((item) => `- ${text(item)}`).join('\n')
      if (block.t === 'table' && Array.isArray(block.rows))
        return block.rows
          .map((row) => (Array.isArray(row) ? row.map(text).join(' | ') : ''))
          .join('\n')
      return ''
    })
    .filter(Boolean)
    .join('\n')

async function searchEntries(scope: ToolScope, input: Record<string, unknown>) {
  const words = fold(text(input.query)).split(/\s+/).filter(Boolean)
  const kind = text(input.kind)
  const detail = input.detail === true
  type Hit = {
    id: string
    kind: string
    name: string
    other: string
    pack?: Pack
    text?: string
    score: number
  }
  const hits: Hit[] = []
  // Any word counts, by its stem: "agarrar" finds "Agarrado", "volando" finds "Volar".
  const stems = words.filter((word) => word.length > 2).map((word) => word.slice(0, 5))
  const score = (name: string, other: string) => {
    const a = fold(name)
    const b = fold(other)
    if (!words.length) return 1
    if (a === words.join(' ') || b === words.join(' ')) return stems.length + 2
    return stems.filter((stem) => a.includes(stem) || b.includes(stem)).length
  }
  for (const pack of packs(
    await scope.db.rpc('get_campaign_rule_packs', { target_campaign: scope.campaignId }),
  )) {
    const index = await scope.db.rpc('get_campaign_rule_pack', {
      target_campaign: scope.campaignId,
      target_pack: pack.id,
      target_category: pack.category,
      at_version: pack.version,
      part: 'index',
    })
    const hidden = new Set(pack.hidden ?? [])
    for (const row of isRecord(index) && Array.isArray(index.rows) ? index.rows : []) {
      if (!isRecord(row) || typeof row.id !== 'string' || hidden.has(row.id)) continue
      const cat = text(row.cat)
      if (kind && cat !== kind) continue
      const name =
        scope.language === 'es' ? text(row.es) || text(row.en) : text(row.en) || text(row.es)
      const other = scope.language === 'es' ? text(row.en) : text(row.es)
      const value = score(name, other)
      if (value) hits.push({ id: row.id, kind: cat, name, other, pack, score: value })
    }
  }
  const homebrew = await scope.db.select(
    'glossary_entries',
    'id,category,name,summary,body',
    { campaign_id: scope.campaignId },
    300,
  )
  for (const row of homebrew) {
    const name = text(row.name)
    if (kind && text(row.category) !== kind) continue
    const value = score(name, '')
    if (value)
      hits.push({
        id: `homebrew.${text(row.id)}`,
        kind: text(row.category),
        name,
        other: '',
        text: [text(row.summary), text(row.body)].filter(Boolean).join('\n').slice(0, 1_500),
        score: value + 1,
      })
  }
  hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  const top = hits.slice(0, detail ? 6 : 40)
  if (detail) {
    // Bodies load once per pack and category, in the reader's language.
    const bodies = new Map<string, Record<string, unknown>>()
    for (const hit of top) {
      if (!hit.pack || hit.text) continue
      const key = `${hit.pack.id}:${hit.pack.category}`
      if (!bodies.has(key)) {
        const part = await scope.db.rpc('get_campaign_rule_pack', {
          target_campaign: scope.campaignId,
          target_pack: hit.pack.id,
          target_category: hit.pack.category,
          at_version: hit.pack.version,
          part: scope.language,
        })
        bodies.set(key, isRecord(part) && isRecord(part.bodies) ? part.bodies : {})
      }
      const body = bodies.get(key)![hit.id]
      if (isRecord(body))
        hit.text = [
          isRecord(body.spell) ? JSON.stringify(body.spell) : '',
          text(body.summary),
          blocksText(body.blocks),
        ]
          .filter(Boolean)
          .join('\n')
          .slice(0, 2_500)
    }
  }
  return {
    total: hits.length,
    entries: top.map(({ id, kind, name, other, text: body }) => ({
      id,
      kind,
      name,
      ...(other && other !== name ? { other_name: other } : {}),
      ...(body ? { text: body } : {}),
    })),
  }
}

async function campaignItems(scope: ToolScope, input: Record<string, unknown>) {
  // The search answers by role: the DM gets every item, a Player the basic catalogue and what
  // they made or carry; an item's value only for the DM or a basic item.
  const rows = await scope.db.rpc('search_campaign_items', {
    target_campaign: scope.campaignId,
    search_query: text(input.query).slice(0, 100),
    max_results: 200,
  })
  const items = (Array.isArray(rows) ? rows : []).filter(isRecord).map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category,
    rarity: row.rarity,
    ...(text(row.description) ? { description: text(row.description).slice(0, 240) } : {}),
    ...(row.value_gp !== null && row.value_gp !== undefined && Number.isFinite(Number(row.value_gp))
      ? { value_gp: Number(row.value_gp) }
      : {}),
  }))
  return { total: items.length, items: items.slice(0, 80) }
}

async function quests(scope: ToolScope) {
  const data = await scope.db.rpc('list_quests', { target_campaign: scope.campaignId })
  const list =
    isRecord(data) && Array.isArray(data.quests) ? data.quests : Array.isArray(data) ? data : []
  return list
    .filter(isRecord)
    .slice(0, 40)
    .map((quest) => ({
      title: quest.title,
      state: quest.status ?? quest.state,
      ...(text(quest.summary) ? { summary: text(quest.summary).slice(0, 600) } : {}),
      // A Player gets published quests and visible objectives only; the DM also their notes.
      ...(quest.published === false ? { draft: true } : {}),
      ...(text(quest.note) ? { dm_note: text(quest.note).slice(0, 600) } : {}),
      objectives: (Array.isArray(quest.objectives) ? quest.objectives : [])
        .filter(isRecord)
        .map((objective) => ({
          text: objective.body,
          done: objective.done === true,
          ...(objective.visible === false ? { hidden: true } : {}),
        })),
    }))
}

/**
 * The date and who comes. The place is often a home address and the notes are for the people at the
 * table: neither goes to an AI provider, nor does the username of somebody without a character.
 */
async function nextSession(scope: ToolScope) {
  const state = await scope.db
    .rpc('get_next_session', { target_campaign: scope.campaignId })
    .catch(() => null)
  if (!isRecord(state) || !isRecord(state.next)) return null
  const { day, time, time_zone } = state.next
  return {
    day,
    time,
    time_zone,
    people: (Array.isArray(state.people) ? state.people : []).filter(isRecord).map((person) => ({
      name: (isRecord(person.character) && text(person.character.name)) || null,
      answer: person.answer ?? null,
    })),
  }
}

/** Different things of the stash one answer names; the rest are counted. */
const STASH_ITEMS = 80

/**
 * What the group keeps together, so that "who has the rope?" is not answered "nobody". Notes, prices
 * and who moved what stay at the table. Null when it cannot be read: the rest of the answer stands.
 */
export async function groupStash(db: Db, campaignId: string, language?: 'es' | 'en') {
  const state = await db.rpc('get_stash', { target_campaign: campaignId }).catch(() => null)
  if (!isRecord(state)) return null
  const units = new Map<string, number>()
  for (const lot of Array.isArray(state.lots) ? state.lots.filter(isRecord) : []) {
    const item = isRecord(lot.definition) ? lot.definition : {}
    const translations = isRecord(item.translations) ? item.translations : {}
    const translated = language ? translations[language] : null
    const name = (isRecord(translated) && text(translated.name).trim()) || text(item.name) || 'item'
    const own = text(lot.custom_name).trim()
    const called = own ? `${own} (${name})` : name
    units.set(called, (units.get(called) ?? 0) + (Number(lot.quantity) || 0))
  }
  const items = [...units].map(([name, quantity]) => ({ name, quantity }))
  return {
    gold: Number(state.gold) || 0,
    items: items.slice(0, STASH_ITEMS),
    ...(items.length > STASH_ITEMS ? { more: items.length - STASH_ITEMS } : {}),
  }
}

async function campaign(scope: ToolScope) {
  const [row] = await scope.db.select(
    'campaigns',
    'name,description,party_level',
    { id: scope.campaignId },
    1,
  )
  const [recap, next, stash] = await Promise.all([
    scope.db.rpc('get_shared_session_recap', { target_campaign: scope.campaignId }).catch(() => ''),
    nextSession(scope),
    groupStash(scope.db, scope.campaignId, scope.language),
  ])
  return {
    name: row?.name ?? null,
    description: text(row?.description) || null,
    party_level: row?.party_level ?? null,
    last_session_recap: text(recap).slice(0, 4_000) || null,
    next_session: next,
    stash,
  }
}

/** The asker's own character in play, or, for a DM without one, the first character of the party. */
async function viewingCharacter(scope: ToolScope): Promise<string | null> {
  const [own] = await scope.db.select(
    'characters',
    'id',
    { campaign_id: scope.campaignId, user_id: scope.db.user, is_active: true },
    1,
  )
  if (own) return text(own.id) || null
  const party = await scope.db
    .rpc('get_party_overview', { target_campaign: scope.campaignId })
    .catch(() => [])
  const first = (Array.isArray(party) ? party : []).find(
    (row) => isRecord(row) && row.is_assigned && typeof row.id === 'string',
  ) as Record<string, unknown> | undefined
  return first ? text(first.id) : null
}

async function shops(scope: ToolScope) {
  const character = await viewingCharacter(scope)
  if (!character) return { shops: [] }
  const front = await scope.db.rpc('get_storefront', {
    target_campaign: scope.campaignId,
    target_character: character,
  })
  const list = isRecord(front) && Array.isArray(front.shops) ? front.shops : []
  return {
    shops: list.filter(isRecord).map((shop) => ({
      name: shop.name,
      ...(text(shop.description) ? { description: text(shop.description).slice(0, 300) } : {}),
      open: shop.is_open !== false,
      sells: (Array.isArray(shop.listings) ? shop.listings : [])
        .filter(isRecord)
        .slice(0, 40)
        .map((listing) => {
          const item = isRecord(listing.item) ? listing.item : {}
          return {
            item: item.name,
            rarity: item.rarity,
            price_gp: listing.price ?? listing.unit_price,
            ...(listing.stock === null || listing.stock === undefined
              ? {}
              : { stock: listing.stock }),
          }
        }),
    })),
  }
}

async function combat(scope: ToolScope) {
  const state = await scope.db.rpc('get_combat_state', {
    target_campaign: scope.campaignId,
    target_encounter: null,
    as_table: false,
  })
  if (!isRecord(state) || !isRecord(state.encounter)) return { fight: null }
  const encounter = state.encounter
  const combatants = (Array.isArray(state.combatants) ? state.combatants : [])
    .filter(isRecord)
    .sort((a, b) => Number(b.initiative ?? -99) - Number(a.initiative ?? -99))
    .map((combatant) => {
      const hp = isRecord(combatant.hp) ? combatant.hp : null
      return {
        name: combatant.name,
        side: combatant.side,
        ...(typeof combatant.initiative === 'number' ? { initiative: combatant.initiative } : {}),
        ...(combatant.is_active ? { acting_now: true } : {}),
        ...(combatant.defeated ? { defeated: true } : {}),
        // Numbers only where the table shows them; otherwise the health band it shows.
        ...(hp
          ? { hp: `${hp.current}/${hp.max}` }
          : combatant.hp_status
            ? { health: combatant.hp_band ?? combatant.hp_status }
            : {}),
        ...(Array.isArray(combatant.conditions) && combatant.conditions.length
          ? { conditions: combatant.conditions }
          : {}),
      }
    })
  return {
    fight: {
      name: encounter.name,
      status: encounter.status,
      round: encounter.round,
      combatants,
    },
  }
}

async function myCharacter(scope: ToolScope) {
  const characters = await scope.db.select(
    'characters',
    'id,name,is_active',
    { campaign_id: scope.campaignId, user_id: scope.db.user, is_active: true },
    5,
  )
  const out: unknown[] = []
  for (const character of characters) {
    const id = text(character.id)
    const [sheet] = await scope.db.select(
      'character_sheets',
      'status,level,max_hp,armor_class,build',
      { character_id: id },
      1,
    )
    const [vitals] = await scope.db.select(
      'character_vitals',
      'current_hp,temp_hp,conditions,concentration,slots_used,hit_dice_spent',
      { character_id: id },
      1,
    )
    const stacks = await scope.db.select(
      'inventory_items',
      'definition_id,quantity,equipped_slot',
      { character_id: id },
      200,
    )
    const known = new Map<string, Record<string, unknown>>()
    if (stacks.length) {
      const defs = await scope.db.select(
        'item_definitions',
        'id,name,category,rarity,weight_lb,properties,description,translations',
        { campaign_id: scope.campaignId },
        1_000,
      )
      for (const def of defs) known.set(text(def.id), def)
    }
    out.push({
      name: character.name,
      sheet: sheet ?? null,
      vitals: vitals ?? null,
      inventory: stacks.map((stack) =>
        itemForOracle(
          {
            ...(known.get(text(stack.definition_id)) ?? { name: 'item' }),
            item: known.get(text(stack.definition_id))?.name ?? 'item',
            quantity: stack.quantity,
            equipped: stack.equipped_slot,
          },
          scope.language,
          characters.length === 1,
        ),
      ),
    })
  }
  return { characters: out }
}

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const list = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : [])
const abilityNames = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const

/** RYT-293: that it is not identified is said apart, and whose picture it has is for the screens. */
const hiddenKeys = new Set(['unidentified', 'looks'])

/**
 * One carried stack as the model reads it: what the item is, in the reader's language. With
 * `detail` the description comes in full (up to 1,200 characters); without it only magic items
 * keep a short one, so a whole party fits in one tool result.
 */
export function itemForOracle(
  stack: Record<string, unknown>,
  language: 'es' | 'en',
  detail: boolean,
): Record<string, unknown> {
  const translated = isRecord(stack.translations) ? stack.translations[language] : null
  const own = isRecord(translated) ? translated : {}
  const name = text(own.name).trim() || text(stack.item) || text(stack.name) || 'item'
  const description = (text(own.description).trim() || text(stack.description)).trim()
  const rarity = text(stack.rarity)
  const magic = !!rarity && rarity !== 'common'
  const chars = detail ? 1_200 : magic ? 140 : 0
  const properties = isRecord(stack.properties)
    ? Object.fromEntries(
        Object.entries(stack.properties).filter(
          ([key, value]) =>
            !hiddenKeys.has(key) &&
            value !== null &&
            value !== undefined &&
            value !== false &&
            value !== '',
        ),
      )
    : {}
  const weight = Number(stack.weight_lb) || 0
  return {
    item: name,
    quantity: stack.quantity,
    equipped: stack.equipped ?? undefined,
    // Its carrier does not know what it is. What it is in truth comes to the DM alone.
    unidentified:
      (isRecord(stack.properties) && stack.properties.unidentified === true) || undefined,
    in_truth: isRecord(stack.hides) ? itemForOracle(stack.hides, language, detail) : undefined,
    category: text(stack.category) || undefined,
    rarity: magic ? rarity : undefined,
    properties: Object.keys(properties).length ? properties : undefined,
    weight_lb: detail && weight ? weight : undefined,
    text:
      chars && description
        ? description.length > chars
          ? `${description.slice(0, chars)}…`
          : description
        : undefined,
  }
}

/**
 * One party sheet as the model reads it: totals instead of the builder's parts. `detail` (one
 * character asked by name) gives features and item descriptions in full.
 */
export function sheetForOracle(
  row: Record<string, unknown>,
  detail: boolean,
  language: 'es' | 'en',
) {
  const featureChars = detail ? 2_000 : 160
  const build = isRecord(row.build) ? row.build : {}
  const base = isRecord(build.baseAbilities) ? build.baseAbilities : {}
  const bonuses = isRecord(build.bonuses) ? build.bonuses : {}
  const abilities = Object.fromEntries(
    abilityNames.map((key) => [key, (num(base[key]) ?? 10) + (num(bonuses[key]) ?? 0)]),
  )
  if (row.basic === true) return basicSheet(row, build, abilities)
  const cut = (value: unknown) => {
    const body = text(value)
    return body.length > featureChars ? `${body.slice(0, featureChars)}…` : body
  }
  const vitals = isRecord(row.vitals) ? row.vitals : null
  return {
    name: row.name,
    level: row.level,
    class: text(build.classLabel) || text(build.classKey) || null,
    subclass: text(build.subclass) || null,
    species: text(build.speciesLabel) || text(build.speciesKey) || null,
    background: text(build.backgroundLabel) || null,
    alignment: text(build.alignment) || undefined,
    abilities,
    saves: build.saves,
    skills: build.skills,
    speed: build.speed,
    languages: text(build.languages) || undefined,
    proficiencies: text(build.proficiencies) || undefined,
    appearance: text(build.appearance) || undefined,
    max_hp: row.max_hp,
    armor_class: row.armor_class,
    ...(vitals
      ? {
          hp: `${vitals.current_hp}/${row.max_hp}${num(vitals.temp_hp) ? ` (+${vitals.temp_hp})` : ''}`,
          conditions: vitals.conditions,
          concentration: vitals.concentration ?? undefined,
          spell_slots_used: vitals.slots_used,
          exhaustion: num(vitals.exhaustion) || undefined,
          heroic_inspiration: vitals.heroic_inspiration || undefined,
        }
      : {}),
    spells: list(build.spells).map((spell) => ({
      name: spell.name,
      level: spell.level,
      prepared: spell.prepared || undefined,
      concentration: spell.concentration || undefined,
      ritual: spell.ritual || undefined,
    })),
    features: list(build.features).map((feature) => ({
      name: feature.name,
      source: feature.source,
      text: cut(feature.description) || undefined,
    })),
    resources: list(build.trackers).map((tracker) => ({
      name: tracker.name,
      max: tracker.max,
      reset: tracker.reset,
    })),
    inventory: list(row.inventory).map((stack) => itemForOracle(stack, language, detail)),
  }
}

/**
 * A teammate's sheet as a Player may read it (owner, 17 December 2026): who they are, their
 * scores, maximum hit points and armor class; live health only when their player shares it.
 */
function basicSheet(
  row: Record<string, unknown>,
  build: Record<string, unknown>,
  abilities: Record<string, number>,
) {
  const vitals = isRecord(row.vitals) ? row.vitals : null
  return {
    name: row.name,
    basic: true,
    level: row.level,
    class: text(build.classLabel) || text(build.classKey) || null,
    subclass: text(build.subclass) || null,
    species: text(build.speciesLabel) || text(build.speciesKey) || null,
    abilities,
    max_hp: row.max_hp,
    armor_class: row.armor_class,
    ...(vitals
      ? {
          hp: `${vitals.current_hp}/${row.max_hp}${num(vitals.temp_hp) ? ` (+${vitals.temp_hp})` : ''}`,
          conditions: vitals.conditions,
          concentration: vitals.concentration ?? undefined,
        }
      : {}),
  }
}

/** RYT-225: every active party sheet, private fields left out by the function. */
async function partySheets(scope: ToolScope, input: Record<string, unknown>) {
  const rows = list(await scope.db.rpc('get_party_sheets', { target_campaign: scope.campaignId }))
  const wanted = fold(text(input.name))
  const chosen = wanted ? rows.filter((row) => fold(text(row.name)).includes(wanted)) : rows
  if (wanted && !chosen.length)
    return { characters: [], note: `No character in the party is called "${text(input.name)}".` }
  // One sheet reads its features and items in full; the whole party gets the first sentence or so.
  const detail = chosen.length === 1
  return { characters: chosen.map((row) => sheetForOracle(row, detail, scope.language)) }
}

/**
 * One tool's data, unclipped (RYT-233: the MCP server shapes and cuts it itself). Throws when a
 * read fails; an unknown name is null.
 */
export async function toolData(scope: ToolScope, name: string, input: unknown): Promise<unknown> {
  const args = isRecord(input) ? input : {}
  switch (name) {
    case 'party':
      return party(scope)
    case 'search_creatures':
      return searchCreatures(scope, args)
    case 'search_entries':
      return searchEntries(scope, args)
    case 'campaign_items':
      return campaignItems(scope, args)
    case 'quests':
      return quests(scope)
    case 'my_character':
      return myCharacter(scope)
    case 'party_sheets':
      return partySheets(scope, args)
    case 'campaign':
      return campaign(scope)
    case 'shops':
      return shops(scope)
    case 'combat':
      return combat(scope)
    default:
      return null
  }
}

/** Runs one tool call; an error becomes a short message the model can read, never a crash. */
export async function runTool(scope: ToolScope, name: string, input: unknown): Promise<string> {
  try {
    const data = await toolData(scope, name, input)
    return data === null ? JSON.stringify({ error: 'unknown tool' }) : clip(data)
  } catch {
    return JSON.stringify({ error: 'not available' })
  }
}
