import { describe, expect, it } from 'vitest'
import type { Db } from '../../supabase/functions/_shared/ai/tools.ts'
import type { ToolContext } from '../../supabase/functions/_shared/mcp/catalog.ts'
import { ToolError } from '../../supabase/functions/_shared/mcp/core.ts'
import { creationTools } from '../../supabase/functions/_shared/mcp/dm-tools.ts'
import { liveTools } from '../../supabase/functions/_shared/mcp/dm-live-tools.ts'
import { lowerIds } from '../../supabase/functions/_shared/mcp/server.ts'

// RYT-235, RYT-236 (ADR 067, D5): which DM tool calls run at once and which wait for approval, and
// that updates keep what the AI did not name.
const campaign = '0b6a3c1e-8f4d-4a8e-9a51-1c2d3e4f5a6b'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
type Call = { name: string; args: Record<string, unknown> }

function fakeDb(tables: Record<string, Record<string, unknown>[]>, rpcs: Record<string, unknown>) {
  const calls: Call[] = []
  const db: Db = {
    user: id(99),
    async rpc(name, args) {
      calls.push({ name, args })
      if (name === 'mcp_queue') return { id: id(77), expires_at: 'tomorrow' }
      return rpcs[name] ?? {}
    },
    async select(table, _columns, filters) {
      return (tables[table] ?? []).filter((row) =>
        Object.entries(filters).every(([k, v]) => row[k] === v),
      )
    },
  }
  return { db, calls }
}

const context = (db: Db): ToolContext => ({ db, campaigns: [], action: id(1) })
const tool = (name: string) => {
  const found = [...creationTools, ...liveTools].find((t) => t.name === name)
  if (!found) throw new Error(name)
  return found
}
const run = (name: string, db: Db, args: Record<string, unknown>) =>
  tool(name).run(context(db), {
    campaign_id: campaign,
    ...tool(name).input.parse({ campaign_id: campaign, ...args }),
  })
const kinds = (calls: Call[]) =>
  calls.filter((c) => c.name === 'mcp_queue').map((c) => String(c.args.kind))

describe('DM creation tools decide what waits (RYT-235)', () => {
  it('saves a draft quest at once and queues anything Players will see', async () => {
    const draft = fakeDb({}, {})
    await run('save_quest', draft.db, { title: 'Draft' })
    expect(draft.calls.map((c) => c.name)).toEqual(['save_quest'])
    const published = fakeDb({}, {})
    await run('save_quest', published.db, { title: 'Out', published: true })
    expect(kinds(published.calls)).toEqual(['save_quest'])
  })

  it('updates keep what is not named, and a published quest always waits', async () => {
    const stored = {
      id: id(5),
      title: 'Duke',
      summary: 'Old summary',
      status: 'active',
      published: true,
      note: 'He serves the lich.',
      objectives: [{ id: id(6), body: 'Follow him', visible: true, done: false }],
    }
    const { db, calls } = fakeDb({}, { list_quests: { quests: [stored] } })
    await run('save_quest', db, { quest_id: id(5), revision: 3, summary: 'New summary' })
    const queued = calls.find((c) => c.name === 'mcp_queue')!
    expect(queued.args.kind).toBe('save_quest')
    expect((queued.args.call as Record<string, unknown>).payload).toMatchObject({
      title: 'Duke',
      summary: 'New summary',
      published: true,
      note: 'He serves the lich.',
      objectives: [{ id: id(6), body: 'Follow him', visible: true, done: false }],
    })
    expect(calls.some((c) => c.name === 'save_quest')).toBe(false)
  })

  it('treats hiding a visible person as a change Players notice', async () => {
    const person = { id: id(7), name: 'Varo', role: 'Lord', dm_only: false, aliases: ['V'] }
    const { db, calls } = fakeDb({}, { get_chronicles: { people: [person] } })
    await run('save_person', db, { person_id: id(7), revision: 2, dm_only: true })
    expect(kinds(calls)).toEqual(['save_person'])
    expect((calls.at(-1)!.args.call as Record<string, unknown>).payload).toMatchObject({
      name: 'Varo',
      role: 'Lord',
      aliases: ['V'],
      dm_only: true,
    })
  })

  it('reads factions and memberships, and keeps a faction a faction when updating it (RYT-238)', async () => {
    const faction = { id: id(8), name: 'El grupo', kind: 'faction', dm_only: true, aliases: [] }
    const membership = {
      id: id(9),
      person_id: id(7),
      faction_id: id(8),
      from_episode: 6,
      until_episode: null,
      main: true,
      dm_only: false,
    }
    const { db, calls } = fakeDb(
      {},
      { get_chronicles: { episodes: [], people: [faction], memberships: [membership] } },
    )
    const cast = (await run('chronicle_cast', db, {})) as Record<string, unknown[]>
    expect(cast.people).toMatchObject([{ person_id: id(8), kind: 'faction' }])
    expect(cast.memberships).toEqual([
      {
        person_id: id(7),
        faction_id: id(8),
        from_episode: 6,
        until_episode: null,
        main: true,
        dm_only: false,
      },
    ])
    await run('save_person', db, { person_id: id(8), revision: 1, role: 'The party' })
    const saved = calls.find((c) => c.name === 'save_chronicle_person')!
    expect(saved.args.payload).toMatchObject({
      name: 'El grupo',
      kind: 'faction',
      role: 'The party',
    })
  })

  it('adds to a draft at once, and queues a running fight or more than ten', async () => {
    const encounter = (status: string) =>
      fakeDb({ encounters: [{ id: id(8), campaign_id: campaign, status, revision: 4 }] }, {})
    const draft = encounter('draft')
    await run('add_to_encounter', draft.db, {
      encounter_id: id(8),
      creatures: [{ name: 'Goblin', count: 3 }],
    })
    expect(draft.calls.map((c) => c.name)).toEqual(['add_combatants'])
    const running = encounter('active')
    await run('add_to_encounter', running.db, {
      encounter_id: id(8),
      creatures: [{ name: 'Goblin', count: 1 }],
    })
    expect(kinds(running.calls)).toEqual(['add_combatants'])
    const many = encounter('draft')
    await run('add_to_encounter', many.db, {
      encounter_id: id(8),
      creatures: [{ name: 'Goblin', count: 11 }],
    })
    expect(kinds(many.calls)).toEqual(['add_combatants'])
    await expect(
      run('add_to_encounter', encounter('ended').db, {
        encounter_id: id(8),
        creatures: [{ name: 'Goblin' }],
      }),
    ).rejects.toBeInstanceOf(ToolError)
  })

  it('creates items only, and plans keep their scene and reward', async () => {
    const item = fakeDb({}, {})
    await run('create_item', item.db, { name: 'Rope', category: 'gear' })
    expect(item.calls[0]).toMatchObject({
      name: 'save_item_definition',
      args: { target_definition: null, expected_revision: null },
    })
    const plan = fakeDb(
      { encounters: [{ id: id(8), campaign_id: campaign, status: 'draft', revision: 4 }] },
      { get_encounter_plan: { sceneId: id(9), reward: '50 gp' } },
    )
    await run('plan_encounter', plan.db, { encounter_id: id(8), attendees: [] })
    expect(plan.calls.find((c) => c.name === 'save_encounter_plan')!.args).toMatchObject({
      target_scene: id(9),
      planned_reward: '50 gp',
      expected_revision: 4,
    })
  })

  it('updates a creature keeping its legendary actions and notes', async () => {
    const { db, calls } = fakeDb(
      {},
      {
        list_combatant_templates: [
          {
            id: id(3),
            name: 'Dragon',
            max_hp: 200,
            legendary_max: 3,
            notes: 'Lair',
            side: 'enemy',
          },
        ],
      },
    )
    await run('save_creature', db, { creature_id: id(3), revision: 1, max_hp: 220 })
    expect(calls.find((c) => c.name === 'save_combatant_template')!.args.data).toMatchObject({
      name: 'Dragon',
      max_hp: 220,
      legendary_max: 3,
      notes: 'Lair',
    })
  })
})

describe('DM live-play tools always wait (RYT-236)', () => {
  const tables = {
    characters: [{ id: id(2), campaign_id: campaign, name: 'Arin' }],
    character_resources: [{ campaign_id: campaign, character_id: id(2), gold: 0.1, revision: 1 }],
    encounters: [
      { id: id(8), campaign_id: campaign, name: 'Bridge', status: 'draft', revision: 6 },
      { id: id(10), campaign_id: campaign, name: 'Live', status: 'active', revision: 2 },
    ],
    item_definitions: [
      { id: id(4), campaign_id: campaign, name: 'Rope', value_gp: 1, revision: 3, archived: false },
      {
        id: id(11),
        campaign_id: campaign,
        name: 'Note',
        value_gp: null,
        revision: 1,
        archived: false,
      },
    ],
    glossary_entries: [{ id: id(12), campaign_id: campaign, name: 'Toll', revision: 4 }],
  }
  const rpcs = {
    list_quests: { quests: [{ id: id(5), title: 'Duke', revision: 7, published: true }] },
    list_item_proposals: [{ id: id(13), revision: 2 }],
  }
  const queued = async (name: string, args: Record<string, unknown>) => {
    const { db, calls } = fakeDb(tables, rpcs)
    await run(name, db, args)
    const write = calls.find((c) => c.name === 'mcp_queue')
    const direct = calls.filter(
      (c) =>
        !['mcp_queue', 'list_quests', 'list_item_proposals', 'get_storeroom_notes'].includes(
          c.name,
        ),
    )
    expect(direct, name).toEqual([])
    return write!.args as { kind: string; call: Record<string, unknown> }
  }

  it('gives nothing that hides something: the DM chooses in Rytta what is seen of it (RYT-293)', async () => {
    const give = { character_id: id(2), item_id: id(4) }
    const face = fakeDb(tables, {
      ...rpcs,
      get_storeroom_notes: { faces: { [id(4)]: { hidden: true, name: 'Old rope' } } },
    })
    await expect(run('give_item', face.db, give)).rejects.toThrow(/hides something/)
    const cursed = fakeDb(
      {
        ...tables,
        item_definitions: [{ id: id(4), campaign_id: campaign, properties: { curse: {} } }],
      },
      rpcs,
    )
    await expect(run('give_item', cursed.db, give)).rejects.toThrow(/hides something/)
    const sell = { shop_id: id(3), item_id: id(4), price: 5 }
    for (const { db } of [face, cursed])
      await expect(run('sell_in_shop', db, sell)).rejects.toThrow(/hides something/)
    for (const { calls } of [face, cursed])
      expect(calls.some((call) => call.name === 'mcp_queue')).toBe(false)
  })

  it('queues gold, items, reveals and deletions and never calls their RPC', async () => {
    for (const [name, args, kind] of [
      [
        'give_gold',
        { lines: [{ character_id: id(2), amount: 0.2 }], reason: 'Bounty' },
        'give_gold',
      ],
      [
        'charge_gold',
        { lines: [{ character_id: id(2), amount: 0.1 }], reason: 'Toll' },
        'charge_gold',
      ],
      ['set_party_level', { level: 4 }, 'party_level'],
      ['give_item', { character_id: id(2), item_id: id(4) }, 'grant_item'],
      ['delete_encounter', { encounter_id: id(8) }, 'delete_encounter'],
      ['delete_quest', { quest_id: id(5) }, 'delete_quest'],
      ['delete_glossary_entry', { entry_id: id(12) }, 'delete_glossary'],
      ['archive_item', { item_id: id(4) }, 'archive_item'],
      ['resolve_proposal', { proposal_id: id(13), resolution: 'reject' }, 'resolve_proposal'],
    ] as const)
      expect((await queued(name, args as Record<string, unknown>)).kind, name).toBe(kind)
  })

  it('takes revisions from Rytta, never from the AI', async () => {
    expect((await queued('delete_encounter', { encounter_id: id(8) })).call).toEqual({
      encounter: id(8),
      expected_revision: 6,
    })
    expect((await queued('delete_quest', { quest_id: id(5) })).call.expected_revision).toBe(7)
    expect(
      (await queued('delete_glossary_entry', { entry_id: id(12) })).call.expected_revision,
    ).toBe(4)
    expect((await queued('archive_item', { item_id: id(4) })).call.expected_revision).toBe(3)
    expect(
      (await queued('resolve_proposal', { proposal_id: id(13), resolution: 'accept' })).call
        .expected_revision,
    ).toBe(2)
    await expect(
      run('delete_encounter', fakeDb(tables, rpcs).db, { encounter_id: id(10) }),
    ).rejects.toBeInstanceOf(ToolError)
  })

  it('sells at a price or the item value, never for nothing', async () => {
    const call = (await queued('sell_in_shop', { shop_id: id(14), item_id: id(4) })).call
    expect((call.definition as Record<string, unknown>).price).toBe(1)
    await expect(
      run('sell_in_shop', fakeDb(tables, rpcs).db, { shop_id: id(14), item_id: id(11) }),
    ).rejects.toThrow('give it a price')
  })

  it('refuses the same character twice and rounds gold to cents', async () => {
    expect(() =>
      tool('give_gold').input.parse({
        campaign_id: campaign,
        reason: 'x',
        lines: [
          { character_id: id(2), amount: 1 },
          { character_id: id(2).toUpperCase(), amount: 1 },
        ],
      }),
    ).toThrow()
    const { db, calls } = fakeDb(tables, rpcs)
    await run('give_gold', db, { lines: [{ character_id: id(2), amount: 0.2 }], reason: 'Bounty' })
    const summary = calls.find((c) => c.name === 'mcp_queue')!.args.summary as {
      lines: { after: number }[]
    }
    expect(summary.lines[0]!.after).toBe(0.3)
  })

  it('marks every tool that can wait as sensitive', () => {
    for (const t of [...creationTools, ...liveTools])
      if (t.write && /approv/.test(t.description)) expect(t.sensitive, t.name).toBe(true)
  })
})

describe('ids reach the database in lower case', () => {
  it('lowers every uuid at any depth and leaves other text alone', () => {
    const upper = id(2).toUpperCase().replace('0000', 'ABCD')
    expect(lowerIds({ a: upper, b: [{ c: upper }], d: 'Hello ABC' })).toEqual({
      a: upper.toLowerCase(),
      b: [{ c: upper.toLowerCase() }],
      d: 'Hello ABC',
    })
  })
})
