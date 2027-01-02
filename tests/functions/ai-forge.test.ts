import { describe, expect, it } from 'vitest'
import bundle from '../../supabase/functions/_shared/ai/import-schema.json' with { type: 'json' }
import {
  hasLocalTools,
  makeAssistants,
  parseRequest,
} from '../../supabase/functions/_shared/ai/core.ts'
import {
  forgePlan,
  forgeSystem,
  parseForgeInput,
  tableResult,
  tableSchemas,
} from '../../supabase/functions/_shared/ai/forge.ts'
import { importSystem } from '../../supabase/functions/_shared/ai/importer.ts'
import {
  oraclePlan,
  oracleResult,
  parseOracleInput,
} from '../../supabase/functions/_shared/ai/oracle.ts'
import {
  clip,
  runTool,
  TOOL_RESULT_CHARS,
  type Db,
  itemForOracle,
} from '../../supabase/functions/_shared/ai/tools.ts'

// RYT-192 to RYT-195: the Forge, the Oracle and Rytta's read-only tools, runtime-free.
const id = '0b6a3c1e-8f4d-4a8e-9a51-1c2d3e4f5a6b'
const forge = (extra: Record<string, unknown> = {}) => ({
  kind: 'creature',
  target: 'campaign',
  language: 'es',
  request: 'Un no-muerto de pantano',
  fields: { cr: '5', role: 'brute' },
  ...extra,
})

describe('Forge input and plans (RYT-192, RYT-193, RYT-195)', () => {
  it('accepts every kind and refuses malformed or oversized requests', () => {
    expect(parseForgeInput(forge())).toMatchObject({ kind: 'creature', fields: { cr: '5' } })
    for (const kind of [
      'spell',
      'feature',
      'feat',
      'item',
      'encounter',
      'shop',
      'loot',
      'hook',
      'npc',
      'adventure',
    ])
      expect(parseForgeInput(forge({ kind })).kind).toBe(kind)
    for (const bad of [
      forge({ kind: 'subclass' }),
      forge({ target: 'pack' }),
      forge({ language: 'fr' }),
      forge({ request: 'x'.repeat(2_001) }),
      forge({ request: '', previous: undefined }),
      forge({ fields: { 'bad name': 1 } }),
      forge({ fields: { cr: { nested: true } } }),
      forge({ previous: { name: 'x' } }),
      forge({ change: 'weaker' }),
      // The Library takes content, never table pieces.
      forge({ kind: 'encounter', target: 'library' }),
      null,
    ])
      expect(() => parseForgeInput(bad)).toThrow()
    expect(parseForgeInput(forge({ previous: { name: 'x' }, change: 'Más débil' }))).toMatchObject({
      change: 'Más débil',
    })
  })

  it('plans content on the deep tier with the campaign tools, and table pieces with structured output', () => {
    const creature = forgePlan(parseForgeInput(forge()))
    expect(creature).toMatchObject({
      tier: 'deep',
      system: 'content',
      streamEntries: true,
      maxTurns: 6,
    })
    expect(creature.tools.map((tool) => tool.name)).toEqual([
      'party',
      'search_creatures',
      'search_entries',
    ])
    expect(creature.schema).toBeUndefined()
    const text = (creature.content[0] as { text: string }).text
    expect(text).toContain('<request>\nUn no-muerto de pantano\n</request>')
    expect(text).toContain('cr: 5; role: brute')
    expect(text).toContain('Spanish only')
    expect(text).toContain('fill name_en and name_es')

    const encounter = forgePlan(parseForgeInput(forge({ kind: 'encounter' })))
    expect(encounter).toMatchObject({ tier: 'deep', system: 'table', streamEntries: false })
    expect(encounter.schema).toBe(tableSchemas.encounter)
    expect(encounter.tools.map((tool) => tool.name)).toEqual(['party', 'search_creatures'])
    const shop = forgePlan(parseForgeInput(forge({ kind: 'shop' })))
    expect(shop).toMatchObject({ tier: 'standard', effort: 'low' })
    expect(shop.tools.map((tool) => tool.name)).toEqual(['campaign_items'])

    // A Library draft reads no campaign and writes both languages.
    const library = forgePlan(parseForgeInput(forge({ target: 'library' })))
    expect(library.tools).toEqual([])
    expect((library.content[0] as { text: string }).text).toContain('both languages')

    // An adventure reads the campaign up front, as a batch request cannot call tools.
    const adventure = forgePlan(parseForgeInput(forge({ kind: 'adventure' })), 'Party: []')
    expect(adventure).toMatchObject({
      tier: 'deep',
      effort: 'high',
      maxTurns: 1,
      maxOutputTokens: 32_000,
    })
    expect(adventure.tools).toEqual([])
    expect((adventure.content[0] as { text: string }).text).toContain('<campaign>\nParty: []')
  })

  it('keeps the importer prompt and shares its format rules with the Forge', () => {
    const forgeText = forgeSystem(bundle as never)
    const importText = importSystem(bundle as never)
    expect(forgeText).toContain('Output: reply with one JSON object')
    expect(forgeText).not.toContain('Write only what the source says')
    expect(importText).toContain('Write only what the source says')
    // Every structured schema closes its objects, as the provider requires.
    const closed = (schema: unknown): boolean =>
      !schema || typeof schema !== 'object'
        ? true
        : Object.values(schema as Record<string, unknown>).every(closed) &&
          ((schema as { type?: string }).type !== 'object' ||
            (schema as { additionalProperties?: boolean }).additionalProperties === false)
    for (const schema of Object.values(tableSchemas)) expect(closed(schema)).toBe(true)
  })

  it('reads table replies and refuses prose', () => {
    expect(tableResult('{"groups":[]}')).toEqual({ groups: [] })
    expect(() => tableResult('No puedo.')).toThrow('bad_output')
  })

  it('serves forge and oracle, marks local tools and only batches on request', () => {
    const assistants = makeAssistants(bundle as never)
    const plan = assistants.forge!.plan(forge())
    expect(plan).toMatchObject({ target: 'campaign', language: 'es', kind: 'creature' })
    expect(hasLocalTools(plan)).toBe(true)
    expect(assistants.forge!.plan(forge({ kind: 'adventure' })).batchOnly).toBe(true)
    expect(assistants.forge!.result('{"entries":[{"kind":"spell"}]}')).toEqual({
      entries: [{ kind: 'spell' }],
    })
    expect(assistants.forge!.result('{"groups":[]}')).toEqual({ groups: [] })
    // A reply with stray text after it keeps its whole entries.
    expect(assistants.forge!.result('{"entries":[{"kind":"spell"}]} }')).toEqual({
      entries: [{ kind: 'spell' }],
    })
    const importer = assistants.importer!.plan({
      mode: 'read',
      target: 'campaign',
      language: 'es',
      url: 'https://example.com/spell',
    })
    // The provider's web fetch is a server tool, not one of Rytta's.
    expect(hasLocalTools(importer)).toBe(false)
    expect(parseRequest({ requestId: id, assistant: 'forge', job: 'submit' }).job).toBe('submit')
    expect(() => parseRequest({ requestId: id, assistant: 'forge', job: 'later' })).toThrow()
  })

  it("drafts a Player's item proposal with a balance note, and nothing else (RYT-221)", () => {
    const item = forge({ kind: 'item', fields: { rarity: 'uncommon' }, purpose: 'proposal' })
    expect(parseForgeInput(item).purpose).toBe('proposal')
    for (const bad of [
      forge({ purpose: 'proposal' }),
      forge({ kind: 'item', purpose: 'proposal', target: 'library' }),
      forge({ kind: 'item', purpose: 'loot' }),
    ])
      expect(() => parseForgeInput(bad)).toThrow()
    const ask = (forgePlan(parseForgeInput(item)).content[0] as { text: string }).text
    expect(ask).toContain('balance_note')
    expect(ask).toContain('The Player asks')
    const plain = (
      forgePlan(parseForgeInput(forge({ kind: 'item' }))).content[0] as { text: string }
    ).text
    expect(plain).not.toContain('balance_note')
    expect(plain).toContain('The DM asks')
    const assistants = makeAssistants(bundle as never)
    expect(assistants.forge!.plan(item).kind).toBe('proposal')
    expect(assistants.forge!.plan(forge({ kind: 'item' })).kind).toBe('item')
  })
})

describe('Oracle (RYT-194)', () => {
  it('accepts a question with a short history and refuses the rest', () => {
    expect(parseOracleInput({ language: 'en', question: ' Can I grapple? ' })).toEqual({
      language: 'en',
      question: 'Can I grapple?',
      history: [],
    })
    for (const bad of [
      { language: 'en', question: '' },
      { language: 'en', question: 'x'.repeat(1_001) },
      { language: 'de', question: 'Hi' },
      { language: 'en', question: 'Hi', history: [{ q: 'a' }] },
      { language: 'en', question: 'Hi', history: Array(4).fill({ q: 'a', a: 'b' }) },
    ])
      expect(() => parseOracleInput(bad)).toThrow()
  })

  it('plans the standard tier with the rules, own-character and campaign tools', () => {
    const plan = oraclePlan(
      parseOracleInput({
        language: 'es',
        question: '¿Puedo agarrar volando?',
        history: [{ q: 'a', a: 'b' }],
      }),
    )
    expect(plan.tier).toBe('standard')
    expect(plan.tools.map((tool) => tool.name)).toEqual([
      'search_entries',
      'my_character',
      'campaign',
      'party',
      'party_sheets',
      'quests',
      'campaign_items',
      'shops',
      'combat',
    ])
    // Rytta's own tools only: no web, no writes.
    expect(plan.tools.every((tool) => !('type' in tool))).toBe(true)
    const text = (plan.content[0] as { text: string }).text
    expect(text).toContain('<asked>a</asked>')
    expect(text).toContain('Answer in Spanish')
  })

  it('keeps only well-formed citations', () => {
    expect(
      oracleResult(
        '{"answer":"Sí.","cites":[{"id":"condition.grappled","name":"Agarrado"},{"id":3},"x"]}',
      ),
    ).toEqual({ answer: 'Sí.', cites: [{ id: 'condition.grappled', name: 'Agarrado' }] })
    expect(() => oracleResult('{"answer":1}')).toThrow('bad_output')
  })
})

describe("Rytta's read-only tools", () => {
  const calls: string[] = []
  const db: Db = {
    user: 'me',
    async rpc(name, args) {
      calls.push(name)
      if (name === 'get_party_overview')
        return [
          { name: 'Kaelen', class_label: 'Wizard', level: 4, is_assigned: true },
          { name: 'Spare', class_label: 'Rogue', level: 1, is_assigned: false },
        ]
      if (name === 'get_campaign_creature_packs')
        return [
          { id: 'p1', ref: 'abcd1234', srd: true, version: 2, enabled: true, hidden: ['goblin'] },
          { id: 'p2', ref: 'ef012345', srd: false, version: 1, enabled: false, hidden: [] },
        ]
      if (name === 'get_campaign_creature_pack')
        return {
          rows: [
            { id: 'bandit', name_en: 'Bandit', name_es: 'Bandido', cr: '1/8', type: 'humanoid' },
            {
              id: 'bandit-captain',
              name_en: 'Bandit Captain',
              name_es: 'Capitán bandido',
              cr: '2',
              type: 'humanoid',
            },
            { id: 'goblin', name_en: 'Goblin', name_es: 'Goblin', cr: '1/4', type: 'fey' },
          ],
        }
      if (name === 'list_combatant_templates')
        return [{ id: 't1', name: 'Bandido del pantano', data: { cr: '1', type: 'humanoid' } }]
      if (name === 'get_campaign_rule_packs')
        return [{ id: 'r1', category: 'spells', version: 5, enabled: true, hidden: [] }]
      if (name === 'get_campaign_rule_pack')
        return args.part === 'index'
          ? {
              rows: [
                { id: 'spell.acid-arrow', cat: 'spell', en: 'Acid Arrow', es: 'Flecha ácida' },
              ],
            }
          : { bodies: { 'spell.acid-arrow': { blocks: [{ t: 'p', x: 'Una flecha verde.' }] } } }
      throw new Error('unexpected')
    },
    async select(table) {
      if (table === 'glossary_entries')
        return [
          { id: 'h1', category: 'spell', name: 'Flecha de lodo', summary: 'Barro.', body: '' },
        ]
      return []
    },
  }
  const scope = { db, campaignId: 'c', language: 'es' as const }

  it('lists the assigned party only', async () => {
    expect(JSON.parse(await runTool(scope, 'party', {}))).toEqual([
      { name: 'Kaelen', class: 'Wizard', level: 4 },
    ])
  })

  it('finds creatures of enabled packs by name, type and CR, never hidden ones', async () => {
    const found = JSON.parse(
      await runTool(scope, 'search_creatures', { query: 'bandido', cr_max: 1 }),
    )
    expect(found.creatures).toEqual([
      { ref: 'bandit', name: 'Bandido', cr: '1/8', type: 'humanoid', source: 'pack' },
      {
        ref: 'template:t1',
        name: 'Bandido del pantano',
        cr: '1',
        type: 'humanoid',
        source: 'homebrew',
      },
    ])
    const all = JSON.parse(await runTool(scope, 'search_creatures', {}))
    expect(all.creatures.map((c: { ref: string }) => c.ref)).not.toContain('goblin')
  })

  it('finds rules in either language and reads their text on request, homebrew included', async () => {
    const found = JSON.parse(
      await runTool(scope, 'search_entries', { query: 'flecha', detail: true }),
    )
    expect(found.entries).toEqual([
      expect.objectContaining({ id: 'homebrew.h1', name: 'Flecha de lodo', text: 'Barro.' }),
      expect.objectContaining({
        id: 'spell.acid-arrow',
        name: 'Flecha ácida',
        text: 'Una flecha verde.',
      }),
    ])
    const english = JSON.parse(await runTool(scope, 'search_entries', { query: 'acid arrow' }))
    expect(english.entries[0]).toMatchObject({ id: 'spell.acid-arrow', other_name: 'Acid Arrow' })
  })

  it('turns failures and unknown tools into a short message, and clips long results', async () => {
    expect(await runTool(scope, 'quests', {})).toBe('{"error":"not available"}')
    expect(await runTool(scope, 'drop_tables', {})).toBe('{"error":"unknown tool"}')
    const long = clip({ text: 'x'.repeat(TOOL_RESULT_CHARS * 2) })
    expect(long.length).toBeLessThan(TOOL_RESULT_CHARS + 60)
    expect(long).toContain('(cut:')
  })
})

describe('Oracle campaign tools as the asker sees them (RYT-199)', () => {
  const asked: { name: string; args: Record<string, unknown> }[] = []
  /** A Player's view: what the role-aware functions return to a Player. */
  const player: Db = {
    user: 'me',
    async rpc(name, args) {
      asked.push({ name, args })
      if (name === 'get_party_overview')
        return [
          {
            id: 'own',
            name: 'Arin',
            class_label: 'Pícaro',
            level: 3,
            is_assigned: true,
            current_hp: 12,
            max_hp: 20,
            temp_hp: 3,
            armor_class: 15,
            conditions: ['poisoned'],
          },
          // A teammate who does not share live: no numbers come back.
          { id: 'mate', name: 'Bera', class_label: 'Clériga', level: 3, is_assigned: true },
        ]
      if (name === 'get_party_sheets')
        return [
          {
            id: 'own',
            name: 'Arin',
            level: 3,
            max_hp: 20,
            armor_class: 15,
            build: {
              classLabel: 'Pícaro',
              speciesLabel: 'Elfo',
              baseAbilities: { str: 8, dex: 15, con: 12, int: 10, wis: 13, cha: 14 },
              bonuses: { str: 0, dex: 2, con: 0, int: 0, wis: 0, cha: 1 },
              spells: [],
              features: [{ name: 'Ataque furtivo', source: 'class', description: 'x'.repeat(400) }],
            },
            vitals: { current_hp: 12, temp_hp: 0, conditions: [], slots_used: [0] },
            inventory: [
              {
                item: 'Dagger',
                quantity: 2,
                equipped: 'main_hand',
                category: 'weapon',
                rarity: 'common',
                weight_lb: 1,
                properties: { dice: '1d4', damageType: 'piercing', finesse: true, light: false },
                description: 'A simple blade.',
                translations: { es: { name: 'Daga', description: 'Una hoja sencilla.' } },
              },
              {
                item: 'Herramientas de ladrón',
                quantity: 1,
                equipped: null,
                category: 'tool',
                rarity: 'common',
                weight_lb: 1,
                properties: {},
                description: 'Ganzúas y un espejo.',
                translations: null,
              },
              {
                item: 'Capa élfica',
                quantity: 1,
                equipped: 'cloak',
                category: 'gear',
                rarity: 'uncommon',
                weight_lb: 1,
                properties: {},
                description: 'y'.repeat(300),
              },
            ],
          },
          {
            id: 'mate',
            name: 'Bera',
            // A teammate: the function sends only the basic sheet (owner, 17 December 2026).
            basic: true,
            level: 3,
            max_hp: 24,
            armor_class: 18,
            build: { classLabel: 'Clériga', baseAbilities: { wis: 16 }, bonuses: { wis: 1 } },
            vitals: { current_hp: 20, temp_hp: 0, conditions: [], concentration: 'Bendición' },
          },
        ]
      if (name === 'list_quests')
        return {
          dm: false,
          quests: [
            {
              title: 'Los mineros perdidos',
              status: 'active',
              summary: 'Desaparecen de noche.',
              objectives: [{ body: 'Bajar a la mina', done: false }],
            },
          ],
        }
      if (name === 'get_shared_session_recap') return 'El grupo llegó a Brana.'
      if (name === 'get_next_session')
        return {
          now: '2026-12-22T10:00:00Z',
          dm: false,
          can_answer: true,
          next: {
            id: 'n1',
            day: '2027-01-07',
            time: '19:00',
            time_zone: 'Europe/Madrid',
            place: 'Casa de Olga',
            note: 'Traed dados',
          },
          people: [
            {
              me: true,
              user_id: 'me',
              name: 'sael_m',
              character: { id: 'own', name: 'Sael', class_key: 'rogue' },
              answer: 'yes',
              note: 'Llego a las 20:00',
            },
            { me: false, user_id: null, name: 'bruna_m', character: null, answer: 'no', note: '' },
            { me: false, user_id: null, name: null, character: null, answer: null, note: '' },
          ],
          last: null,
        }
      if (name === 'get_stash')
        return {
          gold: 146,
          me: { character_id: 'own', name: 'Sael', gold: 3, here: true },
          lots: [
            {
              quantity: 2,
              custom_name: null,
              notes: 'Del pozo',
              definition: {
                name: 'Rope',
                translations: { es: { name: 'Cuerda' } },
                description: 'Cáñamo.',
              },
            },
            {
              quantity: 1,
              custom_name: null,
              definition: { name: 'Rope', translations: { es: { name: 'Cuerda' } } },
            },
            { quantity: 1, custom_name: 'Alba', definition: { name: 'Lantern' } },
          ],
          moves: [{ kind: 'left', who: { name: 'Bruna' } }],
        }
      if (name === 'search_campaign_items')
        return [
          { id: 'i1', name: 'Cuerda', category: 'gear', rarity: 'common', value_gp: 1 },
          { id: 'i2', name: 'Daga de Arin', category: 'weapon', rarity: 'common', value_gp: null },
        ]
      if (name === 'get_storefront')
        return {
          shops: [
            {
              name: 'La Forja',
              is_open: true,
              listings: [{ price: 15, stock: 2, item: { name: 'Espada larga', rarity: 'common' } }],
            },
          ],
        }
      if (name === 'get_combat_state')
        return {
          encounter: { name: 'Emboscada', status: 'active', round: 2 },
          combatants: [
            {
              name: 'Arin',
              side: 'party',
              initiative: 12,
              is_active: true,
              hp: { current: 12, max: 20 },
            },
            { name: 'Lobo', side: 'enemy', initiative: 15, hp_status: 'wounded', hp_band: 'half' },
          ],
        }
      throw new Error('unexpected')
    },
    async select(table, _columns, filters) {
      if (table === 'campaigns')
        return [{ name: 'Brana', description: 'Minas y cultos.', party_level: 3 }]
      if (table === 'characters' && filters.user_id === 'me') return [{ id: 'own' }]
      return []
    },
  }
  const scope = { db: player, campaignId: 'c', language: 'es' as const }

  it('reads the campaign and the recap the DM shared', async () => {
    expect(JSON.parse(await runTool(scope, 'campaign', {}))).toEqual({
      name: 'Brana',
      description: 'Minas y cultos.',
      party_level: 3,
      last_session_recap: 'El grupo llegó a Brana.',
      // RYT-263: the date and which characters come.
      next_session: {
        day: '2027-01-07',
        time: '19:00',
        time_zone: 'Europe/Madrid',
        people: [
          { name: 'Sael', answer: 'yes' },
          { name: null, answer: 'no' },
          { name: null, answer: null },
        ],
      },
      // RYT-265: what the group keeps together, by name.
      stash: {
        gold: 146,
        items: [
          { name: 'Cuerda', quantity: 3 },
          { name: 'Alba (Lantern)', quantity: 1 },
        ],
      },
    })
    // Neither where people play nor what they are called outside the game goes to a provider.
    expect(await runTool(scope, 'campaign', {})).not.toMatch(
      /Casa de Olga|dados|20:00|sael_m|bruna_m/,
    )
    // Nor the notes of a thing, nor who left it.
    expect(await runTool(scope, 'campaign', {})).not.toMatch(/pozo|Bruna|Cáñamo/)
  })

  it('names at most eighty things of the stash, and answers without it where it cannot be read', async () => {
    const withStash = async (answer: () => unknown) => {
      const db: Db = {
        ...player,
        rpc: async (name, args) => (name === 'get_stash' ? answer() : player.rpc(name, args)),
      }
      return JSON.parse(await runTool({ ...scope, db }, 'campaign', {})) as { stash: unknown }
    }
    const lots = Array.from({ length: 90 }, (_, i) => ({
      quantity: 1,
      definition: { name: `Cosa ${i}` },
    }))
    const full = (await withStash(() => ({ gold: 0, lots }))).stash as {
      items: unknown[]
      more: number
    }
    expect([full.items.length, full.more]).toEqual([80, 10])
    expect((await withStash(() => ({ gold: 0, lots: [] }))).stash).toEqual({ gold: 0, items: [] })
    const failed = await withStash(() => {
      throw new Error('unknown function')
    })
    expect(failed).toMatchObject({ name: 'Brana', stash: null })
  })

  it('has no next session without a date, or where it cannot be read', async () => {
    const answers = [
      () => ({ dm: true, next: null, people: [], last: { day: '2026-12-10', place: 'Casa' } }),
      () => {
        throw new Error('unknown function')
      },
    ]
    for (const answer of answers) {
      const db: Db = {
        ...player,
        rpc: async (name, args) =>
          name === 'get_next_session' ? answer() : player.rpc(name, args),
      }
      const read = JSON.parse(await runTool({ ...scope, db }, 'campaign', {}))
      expect(read).toMatchObject({ name: 'Brana', next_session: null })
    }
  })

  it('shows party numbers only where the function returns them', async () => {
    expect(JSON.parse(await runTool(scope, 'party', {}))).toEqual([
      {
        name: 'Arin',
        class: 'Pícaro',
        level: 3,
        hp: '12/20 (+3)',
        armor_class: 15,
        conditions: ['poisoned'],
      },
      { name: 'Bera', class: 'Clériga', level: 3 },
    ])
  })

  it('reads that something is not identified, and only from the DM what it is (RYT-293)', () => {
    const seems = {
      item: 'Cobre',
      quantity: 1,
      equipped: null,
      properties: { unidentified: true, looks: 'plainRing' },
    }
    expect(itemForOracle(seems, 'es', true)).toMatchObject({ item: 'Cobre', unidentified: true })
    expect(itemForOracle(seems, 'es', true)).not.toHaveProperty('in_truth.item')
    expect(JSON.stringify(itemForOracle(seems, 'es', true))).not.toContain('plainRing')
    const dm = { ...seems, hides: { item: 'Ring of Protection', properties: { attunement: true } } }
    expect(itemForOracle(dm, 'es', true).in_truth).toMatchObject({
      item: 'Ring of Protection',
      properties: { attunement: true },
    })
  })

  it('reads the own sheet in full and a teammate only basic, with totals and short features (RYT-225)', async () => {
    const all = JSON.parse(await runTool(scope, 'party_sheets', {}))
    expect(all.characters.map((c: { name: string }) => c.name)).toEqual(['Arin', 'Bera'])
    expect(all.characters[0]).toMatchObject({
      class: 'Pícaro',
      species: 'Elfo',
      abilities: { str: 8, dex: 17, con: 12, int: 10, wis: 13, cha: 15 },
      hp: '12/20',
    })
    // The whole party reads what each item is; only magic items keep a short description.
    expect(all.characters[0].inventory).toEqual([
      {
        item: 'Daga',
        quantity: 2,
        equipped: 'main_hand',
        category: 'weapon',
        properties: { dice: '1d4', damageType: 'piercing', finesse: true },
      },
      { item: 'Herramientas de ladrón', quantity: 1, category: 'tool' },
      {
        item: 'Capa élfica',
        quantity: 1,
        equipped: 'cloak',
        category: 'gear',
        rarity: 'uncommon',
        text: `${'y'.repeat(140)}…`,
      },
    ])
    expect(all.characters[0].features[0].text).toHaveLength(161)
    expect(all.characters[1]).toEqual({
      name: 'Bera',
      basic: true,
      level: 3,
      class: 'Clériga',
      subclass: null,
      species: null,
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 17, cha: 10 },
      max_hp: 24,
      armor_class: 18,
      hp: '20/24',
      conditions: [],
      concentration: 'Bendición',
    })
    const one = JSON.parse(await runTool(scope, 'party_sheets', { name: 'arin' }))
    expect(one.characters).toHaveLength(1)
    expect(one.characters[0].features[0].text).toHaveLength(400)
    // One character asked by name reads every item's description, in the asker's language.
    expect(one.characters[0].inventory[0]).toMatchObject({
      item: 'Daga',
      weight_lb: 1,
      text: 'Una hoja sencilla.',
    })
    expect(one.characters[0].inventory[1].text).toBe('Ganzúas y un espejo.')
    expect(one.characters[0].inventory[2].text).toHaveLength(300)
    const none = JSON.parse(await runTool(scope, 'party_sheets', { name: 'Zed' }))
    expect(none.characters).toEqual([])
  })

  it('passes the journal as given: summary and objectives, no DM fields for a Player', async () => {
    expect(JSON.parse(await runTool(scope, 'quests', {}))).toEqual([
      {
        title: 'Los mineros perdidos',
        state: 'active',
        summary: 'Desaparecen de noche.',
        objectives: [{ text: 'Bajar a la mina', done: false }],
      },
    ])
  })

  it('searches items by role and keeps a value only when the function gives one', async () => {
    const result = JSON.parse(await runTool(scope, 'campaign_items', { query: 'cuerda' }))
    expect(asked.at(-1)).toEqual({
      name: 'search_campaign_items',
      args: { target_campaign: 'c', search_query: 'cuerda', max_results: 200 },
    })
    expect(result.items).toEqual([
      { id: 'i1', name: 'Cuerda', category: 'gear', rarity: 'common', value_gp: 1 },
      { id: 'i2', name: 'Daga de Arin', category: 'weapon', rarity: 'common' },
    ])
  })

  it("reads the shops through the asker's own character", async () => {
    const result = JSON.parse(await runTool(scope, 'shops', {}))
    expect(asked.at(-1)).toEqual({
      name: 'get_storefront',
      args: { target_campaign: 'c', target_character: 'own' },
    })
    expect(result).toEqual({
      shops: [
        {
          name: 'La Forja',
          open: true,
          sells: [{ item: 'Espada larga', rarity: 'common', price_gp: 15, stock: 2 }],
        },
      ],
    })
  })

  it('reads the fight in turn order with the health the table shows', async () => {
    expect(JSON.parse(await runTool(scope, 'combat', {}))).toEqual({
      fight: {
        name: 'Emboscada',
        status: 'active',
        round: 2,
        combatants: [
          { name: 'Lobo', side: 'enemy', initiative: 15, health: 'half' },
          { name: 'Arin', side: 'party', initiative: 12, acting_now: true, hp: '12/20' },
        ],
      },
    })
  })

  it("shows a DM the journal's drafts, hidden objectives and notes", async () => {
    const dm: Db = {
      ...player,
      async rpc(name) {
        if (name === 'list_quests')
          return {
            dm: true,
            quests: [
              {
                title: 'El culto',
                status: 'rumour',
                published: false,
                note: 'El alcalde es el líder.',
                objectives: [{ body: 'Descubrir al líder', done: false, visible: false }],
              },
            ],
          }
        throw new Error('unexpected')
      },
    }
    expect(JSON.parse(await runTool({ ...scope, db: dm }, 'quests', {}))).toEqual([
      {
        title: 'El culto',
        state: 'rumour',
        draft: true,
        dm_note: 'El alcalde es el líder.',
        objectives: [{ text: 'Descubrir al líder', done: false, hidden: true }],
      },
    ])
  })
})
