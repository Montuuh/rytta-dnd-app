import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-257: the campaign search adds no read of its own. It shows whatever these reads send, so a
// change to one of their payloads would reach the search unseen: this file holds one hidden thing
// per kind, named with the same word, and checks who receives that word from every read it uses.
const db = new PGlite()
type Json = Record<string, unknown>
const secret = 'quimera'

const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}
const asAnon = async () => {
  await db.exec('reset role; set role anon')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const scalar = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
const call = <T = string>(fn: string, ...args: unknown[]) =>
  scalar<T>(
    `select public.${fn}(${args.map((_, at) => `$${at + 1}`).join(', ')}) result`,
    args.map((arg) => (arg !== null && typeof arg === 'object' ? JSON.stringify(arg) : arg)),
  )

let editor: string, dm: string, player: string, peer: string, otherDm: string, outsider: string
let c: string, elsewhere: string, srd: string
let ilse: string, tomas: string

async function user(label: string) {
  const id = randomUUID()
  await asSystem()
  await db.query(
    'insert into auth.users(id, email, email_confirmed_at, created_at) values ($1, $2, now(), now())',
    [id, `${label}@example.com`],
  )
  return id
}
async function character(name: string, who: string, label: string) {
  await asUser(dm)
  const id = await call('create_character', c, name)
  const invitation = await call('invite_character_player', c, id, `${label}@example.com`)
  await asUser(who)
  await call('respond_campaign_invitation', invitation, true)
  await asUser(dm)
  await db.query(
    `select public.save_character_sheet($1, $2, 0, 3, 20, 14, '{}'::jsonb, true, $3)`,
    [c, id, randomUUID()],
  )
  return id
}
async function rulesPack() {
  await asUser(editor)
  const { id } = await call<{ id: string }>(
    'save_content_pack',
    null,
    null,
    { slug: 'srd-5-2-1', title_en: 'SRD', title_es: 'SRD' },
    randomUUID(),
  )
  const entry = (kind: string, key: string, name: string, index: Json) => ({
    kind,
    key,
    name_en: name,
    name_es: name,
    data: {
      index: { en: name, es: name, ...index },
      en: { page: 1, name, summary: name, blocks: [{ p: name }] },
      es: { page: 1, name, summary: name, blocks: [{ p: name }] },
    },
  })
  for (const one of [
    entry('condition', 'grappled', 'Agarrado', { id: 'condition.grappled', cat: 'condition' }),
    entry('condition', 'retired', 'Regla retirada', { id: 'condition.retired', cat: 'condition' }),
    entry('creature', 'wolf', 'Lobo', { cr: '1', hp: 11 }),
  ])
    await call('save_content_entry', id, null, null, one, randomUUID())
  await call('publish_content_pack', id, 0, randomUUID())
  await asSystem()
  const revision = await scalar<number>(
    'select revision result from public.content_packs where id = $1',
    [id],
  )
  await asUser(editor)
  await call('set_content_pack_visibility', id, revision, 'public', randomUUID())
  return id
}

const modules = ['party', 'inventory', 'shops', 'quests', 'chronicles', 'combat', 'glossary']
const setModules = async (list: string[]) => {
  await asUser(dm)
  await db.query('select public.set_campaign_modules($1, $2)', [c, list])
}

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
      raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}',
      created_at timestamptz, last_sign_in_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
    create publication supabase_realtime;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated, anon;
    grant select, insert, delete on storage.objects to authenticated;`)
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  await db.exec(relaxQuotasSql)

  editor = await user('editor')
  dm = await user('dm')
  player = await user('player')
  peer = await user('peer')
  otherDm = await user('otherdm')
  outsider = await user('outsider')
  await asSystem()
  await db.query('insert into private.super_admins (user_id) values ($1)', [editor])
  srd = await rulesPack()
  await asUser(otherDm)
  elsewhere = await call('create_campaign', 'Otra mesa')
  await asUser(dm)
  c = await call('create_campaign', 'Costa hundida')
  ilse = await character('Ilse', player, 'player')
  tomas = await character('Tomás', peer, 'peer')
  await setModules(modules)
  await db.query('select public.set_character_live_sharing($1, $2, false)', [c, tomas])

  // Rules: one entry the campaign hides, and a house rule.
  await call('set_campaign_content_hidden', c, srd, 'condition', 'retired', true)
  await call('save_glossary_entry', c, randomUUID(), null, {
    category: 'rule',
    name: 'Marea viva',
    aliases: [],
    summary: '',
    body: '',
    facts: [],
    srd_ref: null,
  })

  // Items: a rope Ilse carries, and a storeroom piece nobody was given.
  const define = (name: string) =>
    call<{ id: string }>(
      'save_item_definition',
      c,
      null,
      null,
      { name, category: 'gear', value_gp: 7 },
      randomUUID(),
    )
  const rope = await define('Cuerda')
  const fang = await define(`Colmillo de ${secret}`)
  await call('grant_item', c, ilse, rope.id, 1, randomUUID())

  // Shops: a hidden one, and a hidden listing in one everybody sees.
  const shop = (name: string, visibility: string) =>
    call('save_shop', c, null, null, { name, visibility, mode: 'auto' }, randomUUID())
  const sell = (where: string, definition_id: string, over: Json = {}) =>
    call('save_listing', c, where, null, null, { definition_id, price: 5, ...over }, randomUUID())
  const market = await shop('Mercado', 'party')
  await sell(market, rope.id)
  await sell(market, fang.id, { visibility: 'hidden' })
  await sell(await shop(`Bazar de la ${secret}`, 'hidden'), rope.id)

  // Quests: a draft, and a hidden objective and a note in a published one.
  const quest = (title: string, over: Json) =>
    call('save_quest', c, randomUUID(), null, {
      title,
      summary: '',
      status: 'active',
      published: true,
      note: '',
      objectives: [],
      ...over,
    })
  await quest('Fuego en el faro', {
    note: `Lo paga la ${secret}`,
    objectives: [
      { id: randomUUID(), body: 'Hablar con la farera', visible: true, done: false },
      { id: randomUUID(), body: `Cazar a la ${secret}`, visible: false, done: false },
    ],
  })
  await quest(`Trato con la ${secret}`, { published: false })

  // People: a hidden one, and a hidden fact and a note in one everybody knows.
  const person = async (name: string, dm_only: boolean) => {
    const id = randomUUID()
    await call('save_chronicle_person', c, id, null, {
      name,
      aliases: [],
      role: '',
      faction: '',
      place: '',
      played_by: '',
      shape: 'circle',
      size: 2,
      first_episode: null,
      dm_only,
    })
    return id
  }
  const nadia = await person('Nadia', false)
  await person(`Madre ${secret}`, true)
  await call('save_chronicle_fact', c, randomUUID(), null, {
    person_id: nadia,
    kind: 'milestone',
    status: null,
    body: `Vio a la ${secret}`,
    certainty: 'confirmed',
    from_episode: 1,
    until_episode: null,
    dm_only: true,
  })
  await call('save_chronicle_note', c, nadia, `Sirve a la ${secret}`)

  // Creatures: the DM's own, in a fight where it is still hidden.
  await call(
    'save_combatant_template',
    c,
    null,
    null,
    {
      name: `Cría de ${secret}`,
      side: 'enemy',
      max_hp: 9,
      armor_class: 12,
      initiative_bonus: 0,
      legendary_max: 0,
      notes: '',
    },
    randomUUID(),
  )
  const { encounter_id } = await call<{ encounter_id: string }>(
    'create_encounter',
    c,
    'Emboscada',
    randomUUID(),
  )
  await call(
    'add_combatants',
    c,
    encounter_id,
    [
      { kind: 'character', character_id: ilse },
      { kind: 'npc', name: secret, max_hp: 9, armor_class: 12, hidden: true },
    ],
    randomUUID(),
  )
  await call('set_encounter_status', c, encounter_id, 'initiative', randomUUID())
  // The other DM has a campaign with the same modules, so only membership can stop them.
  await asUser(otherDm)
  await db.query('select public.set_campaign_modules($1, $2)', [elsewhere, modules])
}, 180000)
afterAll(() => db.close())

/** Every read of the search; `dmOnly` ones are never asked for a Player and refuse one anyway. */
type Read = { name: string; sql: string; args: () => unknown[]; dmOnly?: boolean }
const rpcs: Read[] = [
  { name: 'get_campaign_rule_packs', sql: '($1)', args: () => [c] },
  { name: 'get_campaign_rule_pack', sql: `($1, $2, 'rules', 1, 'index')`, args: () => [c, srd] },
  { name: 'list_quests', sql: '($1)', args: () => [c] },
  { name: 'get_chronicles', sql: '($1)', args: () => [c] },
  { name: 'get_storefront', sql: '($1, $2)', args: () => [c, ilse] },
  { name: 'get_combat_state', sql: '($1, null, false)', args: () => [c] },
  { name: 'get_shop_admin', sql: '($1)', args: () => [c], dmOnly: true },
  { name: 'list_combatant_templates', sql: '($1)', args: () => [c], dmOnly: true },
  { name: 'get_campaign_creature_packs', sql: '($1)', args: () => [c], dmOnly: true },
  {
    name: 'get_campaign_creature_pack',
    sql: `($1, $2, 1, 'index')`,
    args: () => [c, srd],
    dmOnly: true,
  },
]
const partyOverview =
  'select jsonb_agg(to_jsonb(row)) result from public.get_party_overview($1) row'
/** The columns the app asks for (inventory/data and glossary/data), never `*`. */
const tables: Record<string, string> = {
  characters: 'id, name, user_id',
  inventory_items: 'id, definition_id, notes, custom_name',
  item_definitions: 'id, name, description, translations',
  inventory_events: 'id, kind',
  character_sheets: 'character_id, level',
  character_resources: 'character_id, gold',
  glossary_entries: 'id, name, summary, body',
}
const readTable = async (table: string) =>
  (await db.query<Json>(`select ${tables[table]} from public.${table} where campaign_id = $1`, [c]))
    .rows
const read = ({ name, sql, args }: Read) =>
  scalar<Json>(`select to_jsonb(public.${name}${sql}) result`, args())
const byName = (name: string) => rpcs.find((one) => one.name === name)!

describe('RYT-257: who may read what the search shows', () => {
  it('refuses every read to anon, an outsider and the DM of another campaign', async () => {
    for (const enter of [asAnon, () => asUser(outsider), () => asUser(otherDm)]) {
      await enter()
      for (const one of rpcs)
        await expect(read(one), one.name).rejects.toThrow(/Forbidden|permission denied/)
      await expect(db.query(partyOverview, [c])).rejects.toThrow(/Forbidden|permission denied/)
    }
  })

  it('gives them no row of any table either', async () => {
    await asAnon()
    for (const table of Object.keys(tables))
      await expect(readTable(table), table).rejects.toThrow(/permission denied/)
    for (const who of [outsider, otherDm]) {
      await asUser(who)
      for (const table of Object.keys(tables)) expect(await readTable(table), table).toEqual([])
      await expect(db.query('select public.get_item_values($1)', [c])).rejects.toThrow(/Forbidden/)
    }
  })

  it('refuses a Player the four reads only the DM has', async () => {
    await asUser(player)
    for (const one of rpcs.filter((candidate) => candidate.dmOnly))
      await expect(read(one), one.name).rejects.toThrow(/Forbidden|permission denied/)
  })

  it('never sends a Player the word of anything hidden, in any payload', async () => {
    await asUser(player)
    for (const one of rpcs.filter((candidate) => !candidate.dmOnly)) {
      const payload = JSON.stringify(await read(one))
      expect(payload.length, one.name).toBeGreaterThan(20)
      expect(payload, one.name).not.toContain(secret)
    }
    for (const table of Object.keys(tables))
      expect(JSON.stringify(await readTable(table)), table).not.toContain(secret)
    expect(await scalar('select public.get_item_values($1) result', [c])).toEqual({})
  })

  it('sends the DM each hidden thing, so the checks above look for something real', async () => {
    await asUser(dm)
    for (const name of [
      'list_quests',
      'get_chronicles',
      'get_combat_state',
      'get_shop_admin',
      'list_combatant_templates',
    ])
      expect(JSON.stringify(await read(byName(name))), name).toContain(secret)
    expect(JSON.stringify(await readTable('item_definitions'))).toContain(secret)
    // Read as Ilse, the shops are hers even for the DM: this is what Player view searches.
    expect(JSON.stringify(await read(byName('get_storefront')))).not.toContain(secret)
  })

  it('gives a Player their own character, items and nobody else’s', async () => {
    await asUser(player)
    expect((await readTable('characters')).map((row) => row.id)).toEqual([ilse])
    expect(await readTable('inventory_items')).toHaveLength(1)
    await asUser(peer)
    expect(await readTable('inventory_items')).toEqual([])
    await expect(read(byName('get_storefront'))).rejects.toThrow(/Forbidden/)
  })

  it('names a teammate who does not share, without their state', async () => {
    await asUser(player)
    const rows = await scalar<Json[]>(partyOverview, [c])
    expect(rows.find((row) => row.id === tomas)).toMatchObject({
      name: 'Tomás',
      is_own: false,
      current_hp: null,
      conditions: null,
      exhaustion: null,
    })
    expect(rows.find((row) => row.id === ilse)).toMatchObject({ is_own: true, conditions: [] })
  })

  it('sends hidden rules with their ids, which is why the search reads only listed entries', async () => {
    await asUser(player)
    const packs = (await read(byName('get_campaign_rule_packs'))) as unknown as {
      hidden: string[]
    }[]
    expect(packs.flatMap((pack) => pack.hidden)).toEqual(['condition.retired'])
    expect(JSON.stringify(await read(byName('get_campaign_rule_pack')))).toContain('Regla retirada')
  })
})

describe('RYT-257: modules turned off', () => {
  it('has the server refuse quests, people and house rules', async () => {
    await setModules(['party'])
    await asUser(player)
    for (const name of ['list_quests', 'get_chronicles'])
      await expect(read(byName(name)), name).rejects.toThrow(/Forbidden/)
    expect(await readTable('glossary_entries')).toEqual([])
    await setModules(modules)
    await asUser(player)
    expect(await readTable('glossary_entries')).toHaveLength(1)
  })

  it('has it still answer for shops, items, the fight and the party: the search gates those', async () => {
    await setModules([])
    await asUser(player)
    for (const name of ['get_storefront', 'get_combat_state'])
      expect(JSON.stringify(await read(byName(name))), name).not.toContain(secret)
    expect(await readTable('inventory_items')).toHaveLength(1)
    expect(await scalar<Json[]>(partyOverview, [c])).toHaveLength(2)
    await setModules(modules)
  })
})
