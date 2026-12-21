import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// The storeroom's client code uses the '@' alias, which this project's Node type check does not
// resolve: it is loaded at run time (Vitest resolves the alias) with the parts the test uses typed.
type ClientRow = { key: string }
type StoreroomClient = {
  buildItemCatalogue: (parts: { pack: unknown; entries: unknown[] }[]) => unknown
  itemPacksSchema: { parse: (value: unknown) => { id: string; version: number }[] }
  itemPackEntriesSchema: { parse: (value: unknown) => { entries: unknown[] } }
  choiceRows: (catalogue: unknown, definitions: unknown[]) => ClientRow[]
  presetRows: (rows: ClientRow[], preset: 'basic') => ClientRow[]
}
const inventoryDomain = (name: string) => `@/features/inventory/domain/${name}`
const storeroomClient = async (): Promise<StoreroomClient> => ({
  ...(await import(inventoryDomain('pack-items'))),
  ...(await import(inventoryDomain('pack-choice'))),
})

// RYT-246: a new campaign is ready to play: what Players see, its cover and the basic set are
// chosen at creation, and the DM reads and changes the campaign's start.
const migration = '20270211120000_campaign_ready_to_play.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type Start = {
  starter_count: number
  starter_live: number
  starter_notice: string
  prep_hidden: boolean
  storeroom_live: number
  session_started: boolean
}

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
const count = async (sql: string, args: unknown[] = []) => {
  await asSystem()
  return Number(await scalar(sql, args))
}

const emails = new Map<string, string>()
async function user(label: string) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await asSystem()
  await db.query(
    'insert into auth.users(id, email, email_confirmed_at, created_at) values ($1, $2, now(), now())',
    [id, emails.get(id)],
  )
  return id
}
const item = (key: string, name: string, extra: Json = {}) => ({
  kind: 'item',
  key,
  name_en: name,
  name_es: `${name} (es)`,
  data: {
    index: { category: 'gear', weightLb: 2, costCp: 150, properties: {}, ...extra },
    en: { description: `${name} text` },
    es: { description: `${name} texto` },
  },
})
const spell = (key: string) => ({
  kind: 'spell',
  key,
  name_en: key,
  name_es: key,
  data: { index: { id: `spell.${key}`, cat: 'spell', en: key, es: key } },
})
async function pack(slug: string, entries: Json[], by: string, open = true) {
  await asUser(by)
  const id = (
    await scalar<{ id: string }>('select public.save_content_pack(null, null, $1, $2) result', [
      JSON.stringify({ slug, title_en: slug, title_es: slug }),
      randomUUID(),
    ])
  ).id
  for (const e of entries)
    await db.query('select public.save_content_entry($1, null, null, $2, $3)', [
      id,
      JSON.stringify(e),
      randomUUID(),
    ])
  await db.query('select public.publish_content_pack($1, 0, $2)', [id, randomUUID()])
  if (open) {
    await asSystem()
    const revision = await scalar<number>(
      'select revision result from public.content_packs where id=$1',
      [id],
    )
    await asUser(by)
    await db.query('select public.set_content_pack_visibility($1, $2, $3, $4)', [
      id,
      revision,
      'public',
      randomUUID(),
    ])
  }
  return id
}

type Options = {
  name?: string
  chosen?: { pack: string; category: string }[]
  modules?: string[] | null
  cover?: string | null
  basic?: boolean
  language?: string
  request?: string | null
}
const fullModules = [
  'party',
  'inventory',
  'shops',
  'quests',
  'chronicles',
  'combat',
  'tabletop',
  'glossary',
]
let admin: string, dm: string, player: string, outsider: string, otherDm: string, editor: string
let srd: string, basics: string, books: string, defaults: { pack: string; category: string }[]
let c: string, elsewhere: string

const create = (options: Options = {}, schema = 'public') =>
  scalar<string>(
    `select ${schema}.create_campaign_with_content($1, $2, $3, $4, $5, $6, $7, $8) result`,
    [
      options.name ?? 'Table',
      '',
      JSON.stringify(options.chosen ?? defaults),
      options.modules === undefined ? fullModules : options.modules,
      options.cover === undefined ? 'coast' : options.cover,
      options.basic ?? true,
      options.language ?? 'es',
      options.request === undefined ? randomUUID() : options.request,
    ],
  )
const start = (campaign: string) =>
  scalar<Start | null>('select public.get_campaign_start($1) result', [campaign])
const basicCount = (chosen = defaults) =>
  scalar<number>('select public.count_basic_items($1) result', [JSON.stringify(chosen)])
const storeroom = async (campaign: string) => {
  await asSystem()
  return (
    await db.query<{ id: string; basic_key: string; archived: boolean; name: string }>(
      'select id, basic_key, archived, name, origin from public.item_definitions where campaign_id = $1 order by basic_key',
      [campaign],
    )
  ).rows
}
const join = async (campaign: string, by: string, who: string, schema = 'public') => {
  await asUser(by)
  const invitation = await scalar<string>(`select ${schema}.invite_campaign_member($1,$2) result`, [
    campaign,
    emails.get(who),
  ])
  await asUser(who)
  await db.query(`select ${schema}.respond_campaign_invitation($1, true)`, [invitation])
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
  const files = readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()
  for (const file of files.filter((f) => f < migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  // A PRE copied before this file receives the remapped DDL.
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of files.filter((f) => f >= migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))

  admin = await user('admin')
  dm = await user('dm')
  player = await user('player')
  outsider = await user('outsider')
  otherDm = await user('otherdm')
  editor = await user('editor')
  await asSystem()
  await db.query('insert into private.super_admins (user_id) values ($1), ($2)', [admin, editor])
  srd = await pack(
    'srd-5-2-1',
    [
      spell('fireball'),
      item('rope', 'Rope'),
      item('longsword', 'Longsword', {
        key: 'longsword',
        category: 'weapon',
        slot_kind: 'one_hand',
      }),
      item('flame-tongue', 'Flame tongue', { category: 'weapon', rarity: 'rare' }),
      item('ruby', 'Ruby', { category: 'treasure' }),
      item('letter', 'Sealed letter', { category: 'quest' }),
      item('arrows', 'Arrows', { category: 'ammo', costCp: 5 }),
    ],
    admin,
  )
  basics = await pack(
    'rytta-basics',
    [
      item('travel-rations', 'Rations', { key: 'travelRations', category: 'consumable' }),
      // Same reference as the SRD's rope: the SRD's wins.
      item('basic-rope', 'Basic rope', { key: 'rope' }),
    ],
    admin,
  )
  books = await pack('owner-books', [item('moon-blade', 'Moon blade')], editor, false)
  defaults = [
    { pack: srd, category: 'spells' },
    { pack: srd, category: 'items' },
    { pack: basics, category: 'items' },
  ]
  await asUser(otherDm)
  elsewhere = await create({ name: 'Elsewhere' })
  await asUser(dm)
  c = await create({ name: 'Ready table', language: 'en' })
  await join(c, dm, player)
}, 180000)
afterAll(() => db.close())

describe('creating a campaign ready to play', () => {
  it('stores the modules, the cover and the basic set, and records the start', async () => {
    await asUser(dm)
    const expected = await basicCount()
    expect(expected).toBe(4)
    await asSystem()
    expect(
      (
        await db.query<Json>('select player_modules, cover from public.campaigns where id = $1', [
          c,
        ])
      ).rows[0],
    ).toEqual({ player_modules: [...fullModules].sort(), cover: 'coast' })
    const items = await storeroom(c)
    expect(items.map((row) => row.basic_key)).toEqual([
      'arrows',
      'longsword',
      'rope',
      'travelRations',
    ])
    expect(items.find((row) => row.basic_key === 'rope')).toMatchObject({
      name: 'Rope',
      origin: 'srd',
    })
    await asUser(dm)
    expect(await start(c)).toEqual({
      starter_count: 4,
      starter_live: 4,
      starter_notice: 'open',
      prep_hidden: false,
      storeroom_live: 4,
      session_started: false,
    })
    const listed = await scalar<Json>(
      'select to_jsonb(x) result from public.list_my_campaigns_with_modules() x where x.id = $1',
      [c],
    )
    expect(listed).toMatchObject({ cover: 'coast', role: 'dm' })
  })

  it('counts what the server brings, and the server brings the client basic preset', async () => {
    const { buildItemCatalogue, itemPacksSchema, itemPackEntriesSchema, choiceRows, presetRows } =
      await storeroomClient()
    await asUser(dm)
    const packs = itemPacksSchema.parse(
      await scalar('select public.get_campaign_item_packs($1) result', [c]),
    )
    const parts = []
    for (const p of packs) {
      const entries = itemPackEntriesSchema.parse(
        await scalar('select public.get_campaign_item_pack($1, $2, $3) result', [
          c,
          p.id,
          p.version,
        ]),
      )
      parts.push({ pack: p, entries: entries.entries })
    }
    const preset = presetRows(choiceRows(buildItemCatalogue(parts), []), 'basic')
      .map((row) => row.key)
      .sort()
    const created = (await storeroom(c)).map((row) => row.basic_key).sort()
    expect(created).toEqual(preset)
    await asUser(dm)
    // The SRD's rope and the basics' rope share a reference: one item.
    expect(await basicCount()).toBe(preset.length)
    expect(await basicCount([{ pack: srd, category: 'spells' }])).toBe(0)
  })

  it('names the basic items in Spanish by default and returns the same campaign on a replay', async () => {
    await asUser(dm)
    const request = randomUUID()
    const before = await count('select count(*) result from public.campaigns')
    await asUser(dm)
    const first = await create({ name: 'Replay', request, language: 'es' })
    expect(await create({ name: 'Replay', request })).toBe(first)
    expect(await count('select count(*) result from public.campaigns')).toBe(before + 1)
    expect((await storeroom(first)).find((row) => row.basic_key === 'rope')!.name).toBe('Rope (es)')
    await asUser(outsider)
    await expect(create({ name: 'Replay', request })).rejects.toThrow('Request mismatch')
  })

  it('keeps three-argument calls working as before', async () => {
    await asUser(dm)
    const positional = await scalar<string>(
      'select public.create_campaign_with_content($1, $2, $3) result',
      ['Old client', '', JSON.stringify(defaults)],
    )
    const named = await scalar<string>(
      'select public.create_campaign_with_content(campaign_name => $1, campaign_description => $2, chosen => $3) result',
      ['Old named', '', JSON.stringify(defaults)],
    )
    for (const id of [positional, named]) {
      await asSystem()
      expect(
        (
          await db.query<Json>('select player_modules, cover from public.campaigns where id = $1', [
            id,
          ])
        ).rows[0],
      ).toEqual({ player_modules: ['party'], cover: null })
      expect(await storeroom(id)).toEqual([])
      await asUser(dm)
      expect(await start(id)).toBeNull()
    }
  })

  it('a null modules keeps the column default; without the basic set the notice is closed', async () => {
    await asUser(dm)
    const id = await create({ name: 'Plain', modules: null, cover: null, basic: false })
    await asSystem()
    expect(
      await scalar('select player_modules result from public.campaigns where id = $1', [id]),
    ).toEqual(['party'])
    await asUser(dm)
    expect(await start(id)).toMatchObject({
      starter_count: 0,
      starter_notice: 'closed',
      storeroom_live: 0,
    })
  })

  it('creates nothing from bad input', async () => {
    const tally = () =>
      count(`select (select count(*) from public.campaigns) * 1000000
        + (select count(*) from public.item_definitions) * 1000
        + (select count(*) from public.campaign_starts) result`)
    const before = await tally()
    await asUser(dm)
    for (const options of [
      { modules: ['party', 'dragons'] },
      { modules: [...fullModules, 'atlas', 'memories', 'stronghold', 'workshop', 'party'] },
      { cover: 'moon' },
      { language: 'fr' },
      { chosen: [{ pack: books, category: 'items' }] },
      { chosen: [{ pack: srd, category: 'creatures' }] },
      { chosen: [{ pack: srd, category: 'items', extra: 1 }] as never },
    ] satisfies Options[])
      await expect(create(options)).rejects.toThrow(/Invalid request|check constraint/)
    await expect(
      db.query(
        "select public.create_campaign_with_content('x', '', '[]', array['party', null]::text[])",
      ),
    ).rejects.toThrow('Invalid request')
    for (const chosen of [[{ pack: books, category: 'items' }], [{ pack: srd, category: 'rules' }]])
      await expect(basicCount(chosen)).rejects.toThrow('Invalid request')
    await expect(db.query("select public.count_basic_items('{}')")).rejects.toThrow(
      'Invalid request',
    )
    expect(await tally()).toBe(before)
  })

  it('counts and brings the caller own private pack', async () => {
    await asUser(editor)
    const chosen = [{ pack: books, category: 'items' }]
    // item_definitions_basic_key_check refuses a reference that starts with a digit, so the item of
    // a pack whose ref starts with one is left out instead of aborting the creation.
    const ref = books.replaceAll('-', '').slice(0, 8)
    const expected = /^[a-z]/.test(ref) ? [`${ref}--moon-blade`] : []
    expect(await basicCount(chosen)).toBe(expected.length)
    const own = await create({ name: 'Own', chosen })
    expect((await storeroom(own)).map((row) => row.basic_key)).toEqual(expected)
  })
})

describe('what Players see', () => {
  const gates = async (campaign: string, who: string) => {
    await asSystem()
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [who])
    const open: string[] = []
    for (const module of ['glossary', 'tabletop', 'quests', 'chronicles'])
      if (
        await scalar<boolean>(
          'select $1::uuid in (select private.my_module_campaign_ids($2)) result',
          [campaign, module],
        )
      )
        open.push(module)
    return open
  }

  it('a full table opens the four SQL-gated modules to a Player; an essential one does not', async () => {
    expect(await gates(c, player)).toEqual(['glossary', 'tabletop', 'quests', 'chronicles'])
    await asUser(player)
    await expect(db.query('select public.list_quests($1)', [c])).resolves.toBeTruthy()
    await expect(db.query('select public.get_chronicles($1)', [c])).resolves.toBeTruthy()
    await asUser(dm)
    const essential = await create({
      name: 'Essential',
      modules: ['party', 'inventory', 'combat'],
    })
    await join(essential, dm, player)
    expect(await gates(essential, player)).toEqual([])
    await asUser(player)
    await expect(db.query('select public.list_quests($1)', [essential])).rejects.toThrow(
      'Forbidden',
    )
    await expect(db.query('select public.get_chronicles($1)', [essential])).rejects.toThrow(
      'Forbidden',
    )
  })
})

describe('the campaign start', () => {
  it('is read and changed by its DM only', async () => {
    const calls: [string, unknown[]][] = [
      ['select public.get_campaign_start($1)', [c]],
      ['select public.update_campaign_start($1, $2)', [c, 'hide_prep']],
      ['select public.undo_starter_items($1, $2)', [c, randomUUID()]],
    ]
    for (const who of [outsider, player, otherDm]) {
      await asUser(who)
      for (const [sql, args] of calls)
        await expect(db.query(sql, args)).rejects.toThrow('Forbidden')
    }
    await asAnon()
    for (const [sql, args] of calls)
      await expect(db.query(sql, args)).rejects.toThrow(/permission denied/)
    await expect(basicCount()).rejects.toThrow(/permission denied/)
    await expect(create()).rejects.toThrow(/permission denied/)
    await asUser(dm)
    expect(await start(c)).toMatchObject({ prep_hidden: false, starter_notice: 'open' })
  })

  it.each(['public', 'pre'])(
    '%s: refuses a removed DM, an inactive member, a Player, an outsider and another DM',
    async (schema) => {
      const owner = await user(`owner-${schema}`)
      const removedDm = await user(`removeddm-${schema}`)
      const removed = await user(`removed-${schema}`)
      const active = await user(`active-${schema}`)
      const stranger = await user(`stranger-${schema}`)
      const rival = await user(`rival-${schema}`)
      await asUser(rival)
      await create({ name: 'Rival table', chosen: [], basic: false }, schema)
      await asUser(owner)
      const id = await create({ name: 'Start denials', chosen: [], basic: false }, schema)
      for (const who of [removedDm, removed, active]) await join(id, owner, who, schema)
      await asUser(owner)
      await db.query(`select ${schema}.change_campaign_member($1, $2, 'dm')`, [id, removedDm])
      await db.query(`select ${schema}.change_campaign_member($1, $2, null)`, [id, removedDm])
      await db.query(`select ${schema}.change_campaign_member($1, $2, null)`, [id, removed])
      await asSystem()
      expect(
        (
          await db.query<Json>(
            `select user_id, role, active from ${schema}.campaign_members
              where campaign_id = $1 and user_id = any($2::uuid[]) order by role, active`,
            [id, [removedDm, removed]],
          )
        ).rows.map((row) => row.active),
      ).toEqual([false, false])
      const calls: [string, unknown[]][] = [
        [`select ${schema}.get_campaign_start($1)`, [id]],
        [`select ${schema}.update_campaign_start($1, $2)`, [id, 'hide_prep']],
        [`select ${schema}.undo_starter_items($1, $2)`, [id, randomUUID()]],
      ]
      for (const who of [removedDm, removed, active, stranger, rival]) {
        await asUser(who)
        for (const [sql, args] of calls)
          await expect(db.query(sql, args), `${sql} as ${who}`).rejects.toThrow('Forbidden')
      }
      await asAnon()
      for (const [sql, args] of calls)
        await expect(db.query(sql, args)).rejects.toThrow(/permission denied/)
      await asUser(owner)
      expect(
        await scalar<Start>(`select ${schema}.get_campaign_start($1) result`, [id]),
      ).toMatchObject({ prep_hidden: false, starter_notice: 'closed' })
    },
  )

  it('has no direct table access for any client role, in production and in PRE', async () => {
    await asSystem()
    const preCampaign = await scalar<string>('select id result from pre.campaigns limit 1')
    for (const as of [() => asAnon(), () => asUser(dm), () => asUser(player)]) {
      await as()
      for (const [schema, helper, campaign] of [
        ['public', 'private', elsewhere],
        ['pre', 'pre_private', preCampaign],
      ])
        for (const sql of [
          `select * from ${schema}.campaign_starts`,
          `update ${schema}.campaign_starts set prep_hidden = true where campaign_id = '${campaign}'`,
          `delete from ${schema}.campaign_starts where campaign_id = '${campaign}'`,
          `insert into ${schema}.campaign_starts (campaign_id) values ('${campaign}')`,
          `select * from ${helper}.campaign_create_requests`,
        ])
          await expect(db.query(sql), sql).rejects.toThrow(/permission denied/)
    }
  })

  it('closes the notice and hides the card, idempotently', async () => {
    await asUser(dm)
    const id = await create({ name: 'Hiding' })
    for (let i = 0; i < 2; i++)
      expect(
        await scalar<Start>('select public.update_campaign_start($1, $2) result', [
          id,
          'close_notice',
        ]),
      ).toMatchObject({ starter_notice: 'closed', prep_hidden: false })
    expect(
      await scalar<Start>('select public.update_campaign_start($1, $2) result', [id, 'hide_prep']),
    ).toMatchObject({ starter_notice: 'closed', prep_hidden: true })
    await expect(
      db.query('select public.update_campaign_start($1, $2)', [id, 'open']),
    ).rejects.toThrow('Invalid request')
    const old = await scalar<string>('select public.create_campaign($1) result', ['Old'])
    // RYT-255 (M9): hiding the card of a campaign without a start record stores the choice
    // (tests/database/dm-command-centre.test.ts); its notice still cannot be closed.
    expect(
      await scalar('select public.update_campaign_start($1, $2) result', [old, 'hide_prep']),
    ).toBeNull()
    await expect(
      db.query('select public.update_campaign_start($1, $2)', [old, 'close_notice']),
    ).rejects.toThrow('Invalid request')
    await expect(
      db.query('select public.undo_starter_items($1, $2)', [old, randomUUID()]),
    ).rejects.toThrow('Invalid request')
  })

  it('knows when the first session started', async () => {
    await asUser(dm)
    const id = await create({ name: 'Session', basic: false })
    expect((await start(id))!.session_started).toBe(false)
    await asSystem()
    await db.query(
      'insert into public.chronicle_sessions (id, campaign_id, episode) values ($1, $2, 1)',
      [randomUUID(), id],
    )
    await asUser(dm)
    expect((await start(id))!.session_started).toBe(true)
  })

  it('undo archives exactly the recorded items, once per request', async () => {
    await asUser(dm)
    const id = await create({ name: 'Undo' })
    const recorded = (await storeroom(id)).map((row) => row.id).sort()
    await asUser(dm)
    const own = await scalar<{ id: string }>(
      'select public.save_item_definition($1, null, null, $2, $3) result',
      [
        id,
        JSON.stringify({ name: 'Lucky coin', category: 'treasure', weight_tenths: 1 }),
        randomUUID(),
      ],
    )
    const request = randomUUID()
    const result = await scalar<{ changed: string[]; changed_count: number }>(
      'select public.undo_starter_items($1, $2) result',
      [id, request],
    )
    expect([...result.changed].sort()).toEqual(recorded)
    expect(await scalar('select public.undo_starter_items($1, $2) result', [id, request])).toEqual(
      result,
    )
    const after = await storeroom(id)
    expect(after.filter((row) => recorded.includes(row.id)).every((row) => row.archived)).toBe(true)
    expect(after.find((row) => row.id === own.id)?.archived).toBe(false)
    await asUser(dm)
    expect(await start(id)).toMatchObject({
      starter_count: recorded.length,
      starter_live: 0,
      starter_notice: 'undone',
    })
    // Closing after an undo keeps it undone.
    await db.query('select public.update_campaign_start($1, $2)', [id, 'close_notice'])
    expect((await start(id))!.starter_notice).toBe('undone')
  })
})

describe('take_pack_item after the draft moved out', () => {
  it('still brings a pack item in and grants it', async () => {
    await asUser(dm)
    const id = await create({ name: 'Take', basic: false })
    await asUser(dm)
    const hero = await scalar<string>('select public.create_character($1, $2) result', [id, 'Hero'])
    const taken = await scalar<Json>(
      'select public.take_pack_item($1, $2, $3, $4, $5, $6) result',
      [id, hero, srd, 'longsword', 2, randomUUID()],
    )
    expect(taken).toMatchObject({ created: true, quantity: 2 })
    await asSystem()
    expect(
      (
        await db.query<Json>(
          'select name, basic_key, value_gp::float, translations from public.item_definitions where id = $1',
          [taken.definition_id],
        )
      ).rows[0],
    ).toEqual({
      name: 'Longsword (es)',
      basic_key: 'longsword',
      value_gp: 1.5,
      translations: {
        en: { name: 'Longsword', description: 'Longsword text' },
        es: { name: 'Longsword (es)', description: 'Longsword texto' },
      },
    })
  })
})

describe('PRE and account deletion', () => {
  it('creates in PRE, and deleting an account removes its creation requests there', async () => {
    const leaver = await user('leaver'),
      heir = await user('heir')
    await asUser(leaver)
    const request = randomUUID()
    const id = await create({ name: 'Pre table', chosen: [], basic: false, request }, 'pre')
    await asSystem()
    expect(
      await scalar('select count(*)::int result from pre.campaign_starts where campaign_id = $1', [
        id,
      ]),
    ).toBe(1)
    expect(
      await scalar(
        'select count(*)::int result from public.campaign_starts where campaign_id = $1',
        [id],
      ),
    ).toBe(0)
    await asUser(leaver)
    const invitation = await scalar<string>('select pre.invite_campaign_member($1, $2) result', [
      id,
      emails.get(heir),
    ])
    await asUser(heir)
    await db.query('select pre.respond_campaign_invitation($1, true)', [invitation])
    await asUser(leaver)
    await db.query("select pre.change_campaign_member($1, $2, 'dm')", [id, heir])
    const key = randomUUID()
    await db.query('select pre.prepare_account_deletion($1)', [key])
    await db.query("select pre.delete_my_account('DELETE', $1)", [key])
    await asSystem()
    expect(
      await scalar(
        'select count(*)::int result from pre_private.campaign_create_requests where user_id = $1',
        [leaver],
      ),
    ).toBe(0)
    expect(await scalar('select count(*)::int result from pre.campaigns where id = $1', [id])).toBe(
      1,
    )
    for (const [schema, helper] of [
      ['public', 'private'],
      ['pre', 'pre_private'],
    ])
      expect(
        await scalar<boolean>(
          `select strpos(pg_get_functiondef('${schema}.delete_my_account(text,uuid)'::regprocedure),
            'delete from ${helper}.campaign_create_requests where user_id = viewer;') > 0 result`,
        ),
      ).toBe(true)
  })

  it('a campaign deleted with its account takes its start and requests with it', async () => {
    const solo = await user('solo')
    await asUser(solo)
    const request = randomUUID()
    const id = await create({ name: 'Solo', request })
    const key = randomUUID()
    await db.query('select public.prepare_account_deletion($1)', [key])
    await db.query("select public.delete_my_account('DELETE', $1)", [key])
    await asSystem()
    for (const sql of [
      'select count(*)::int result from public.campaign_starts where campaign_id = $1',
      'select count(*)::int result from private.campaign_create_requests where campaign_id = $1',
    ])
      expect(await scalar(sql, [id])).toBe(0)
  })
})
