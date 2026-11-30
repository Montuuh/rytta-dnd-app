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

  it('plans the standard tier with the rules and own-character tools only', () => {
    const plan = oraclePlan(
      parseOracleInput({
        language: 'es',
        question: '¿Puedo agarrar volando?',
        history: [{ q: 'a', a: 'b' }],
      }),
    )
    expect(plan.tier).toBe('standard')
    expect(plan.tools.map((tool) => tool.name)).toEqual(['search_entries', 'my_character'])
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
