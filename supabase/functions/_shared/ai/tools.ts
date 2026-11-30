// RYT-192 to RYT-194 (ADR 062, decision 3): Rytta's read-only tools. The function runs them with
// the caller's session, so PostgreSQL RLS decides what each one returns: a Player's question can
// never reach DM-only data. No tool writes. Runtime-free: the Deno entry passes a `Db` built on
// the caller's client, and unit tests pass a fake.

export type ToolName =
  'party' | 'search_creatures' | 'search_entries' | 'campaign_items' | 'quests' | 'my_character'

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
      "The campaign's player characters in play: name, class and level. Use it to size what you write for the party.",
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
      "The items defined in the campaign's storeroom: id, name, category and rarity. Use these ids for shop stock and loot.",
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      additionalProperties: false,
    },
  },
  quests: {
    description: "The campaign's quest journal: titles and states, to connect new hooks.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  my_character: {
    description:
      "The asking member's own characters in this campaign: sheet (class, level, abilities, spells, features), current hit points, conditions and inventory. Never anyone else's.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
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
    .map((row) => ({ name: row.name, class: row.class_label ?? row.class_key, level: row.level }))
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
  const words = fold(text(input.query)).split(/\s+/).filter(Boolean)
  const rows = await scope.db.select(
    'item_definitions',
    'id,name,category,rarity,archived',
    { campaign_id: scope.campaignId, archived: false },
    1_000,
  )
  const items = rows
    .filter((row) =>
      words.every((word) => fold(`${text(row.name)} ${text(row.category)}`).includes(word)),
    )
    .map((row) => ({ id: row.id, name: row.name, category: row.category, rarity: row.rarity }))
  return { total: items.length, items: items.slice(0, 80) }
}

async function quests(scope: ToolScope) {
  const data = await scope.db.rpc('list_quests', { target_campaign: scope.campaignId })
  const list =
    isRecord(data) && Array.isArray(data.quests) ? data.quests : Array.isArray(data) ? data : []
  return list
    .filter(isRecord)
    .slice(0, 40)
    .map((quest) => ({ title: quest.title, state: quest.status ?? quest.state }))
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
    const names = new Map<string, string>()
    if (stacks.length) {
      const defs = await scope.db.select(
        'item_definitions',
        'id,name',
        { campaign_id: scope.campaignId },
        1_000,
      )
      for (const def of defs) names.set(text(def.id), text(def.name))
    }
    out.push({
      name: character.name,
      sheet: sheet ?? null,
      vitals: vitals ?? null,
      inventory: stacks.map((stack) => ({
        item: names.get(text(stack.definition_id)) ?? 'item',
        quantity: stack.quantity,
        equipped: stack.equipped_slot ?? undefined,
      })),
    })
  }
  return { characters: out }
}

/** Runs one tool call; an error becomes a short message the model can read, never a crash. */
export async function runTool(scope: ToolScope, name: string, input: unknown): Promise<string> {
  const args = isRecord(input) ? input : {}
  try {
    switch (name) {
      case 'party':
        return clip(await party(scope))
      case 'search_creatures':
        return clip(await searchCreatures(scope, args))
      case 'search_entries':
        return clip(await searchEntries(scope, args))
      case 'campaign_items':
        return clip(await campaignItems(scope, args))
      case 'quests':
        return clip(await quests(scope))
      case 'my_character':
        return clip(await myCharacter(scope))
      default:
        return JSON.stringify({ error: 'unknown tool' })
    }
  } catch {
    return JSON.stringify({ error: 'not available' })
  }
}
