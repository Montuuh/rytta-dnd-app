import { PGlite } from '@electric-sql/pglite'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-235 (ADR 067, decision 5): what a DM's AI prepares for Players to see waits for the DM.
const migration = '20270130120000_mcp_dm_creation.sql'
const db = new PGlite()
const schemas = ['public', 'pre'] as const
type Schema = (typeof schemas)[number]
type Json = Record<string, unknown>

const serverKey = 'k'.repeat(16) + randomUUID()
const claude = randomUUID()
const callback = 'https://claude.ai/api/mcp/auth_callback'

const setClaims = async (claims: Json, headers: Json) => {
  await db.query(
    "select set_config('request.jwt.claims', $1, false), set_config('request.headers', $2, false), set_config('request.path', '', false)",
    [JSON.stringify(claims), JSON.stringify(headers)],
  )
}
const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  await setClaims({ sub: id, role: 'authenticated' }, {})
}
const asServer = async (id: string) => {
  await asUser(id)
  await setClaims(
    { sub: id, role: 'authenticated', client_id: claude },
    { 'x-rytta-mcp': serverKey },
  )
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
  await setClaims({}, {})
}
const scalar = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result

const emails = new Map<string, string>()
async function user(label: string) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await asSystem()
  await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())', [
    id,
    emails.get(id),
  ])
  return id
}

async function connect(schema: Schema, who: string, campaigns: string[], toolsets: string[]) {
  const id = `auth-${randomUUID()}`
  await asSystem()
  await db.query(
    `insert into auth.oauth_authorizations(authorization_id,client_id,user_id,redirect_uri,resource,status,expires_at)
     values ($1,$2,$3,$4,'https://mcp.rytta.app','pending',now() + interval '10 minutes')`,
    [id, claude, who, callback],
  )
  await db.query(
    'insert into auth.oauth_consents(id,user_id,client_id,scopes,granted_at) values ($1,$2,$3,$4,now())',
    [randomUUID(), who, claude, 'email'],
  )
  await asUser(who)
  return scalar<string>(`select ${schema}.mcp_save_connection($1,$2,$3) result`, [
    id,
    campaigns,
    toolsets,
  ])
}

async function table(schema: Schema) {
  const dm = await user('dm'),
    player = await user('player')
  await asUser(dm)
  const c = await scalar<string>(`select ${schema}.create_campaign('Astyr') result`)
  const invitation = await scalar(`select ${schema}.invite_campaign_member($1,$2) result`, [
    c,
    emails.get(player),
  ])
  await asUser(player)
  await db.query(`select ${schema}.respond_campaign_invitation($1,true)`, [invitation])
  await asUser(dm)
  await db.query(`select ${schema}.mcp_set_campaign_access($1,true,true,0)`, [c])
  await connect(schema, dm, [c], ['encounters', 'story', 'homebrew', 'bestiary'])
  await connect(schema, player, [c], ['player'])
  /** The server opens a call of `tool` for `who` and queues a change of `kind` in it. */
  const queueAs = async (who: string, tool: string, toolset: string, kind: string, call: Json) => {
    await asServer(who)
    const begun = await scalar<Json>(`select ${schema}.mcp_begin($1,$2,$3,true,null) result`, [
      tool,
      toolset,
      c,
    ])
    if (begun.status !== 'ok') return begun
    return scalar<Json>(`select ${schema}.mcp_queue($1,$2,$3,$4) result`, [
      begun.action,
      kind,
      { title: 'A change', lines: [], visible_to_players: true },
      call,
    ])
  }
  const decide = async (who: string, id: unknown) => {
    await asUser(who)
    return scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [id])
  }
  return { dm, player, c, queueAs, decide }
}

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
    create table auth.oauth_clients(id uuid primary key, client_name text, redirect_uris text, deleted_at timestamptz);
    create table auth.oauth_authorizations(id uuid primary key default gen_random_uuid(), authorization_id text unique,
      client_id uuid, user_id uuid, redirect_uri text, resource text, status text, expires_at timestamptz);
    create table auth.oauth_consents(id uuid primary key, user_id uuid, client_id uuid, scopes text,
      granted_at timestamptz, revoked_at timestamptz);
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
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of files.filter((f) => f >= migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  await db.query('insert into auth.oauth_clients(id,client_name,redirect_uris) values ($1,$2,$3)', [
    claude,
    'Claude',
    callback,
  ])
  await db.query('insert into mcp.server_keys(hash) values ($1)', [
    createHash('sha256').update(serverKey).digest('hex'),
  ])
}, 180000)
afterAll(() => db.close())

describe.each(schemas)('%s: DM changes Players will see', (schema) => {
  it('publishes a quest only once the DM approves it', async () => {
    const t = await table(schema)
    const quest = randomUUID()
    const payload = {
      title: 'The duke',
      summary: 'Find out who he serves.',
      status: 'active',
      published: true,
      note: 'He serves the lich.',
      objectives: [{ id: randomUUID(), body: 'Follow him', visible: true, done: false }],
    }
    const queued = await t.queueAs(t.dm, 'save_quest', 'story', 'save_quest', {
      quest,
      expected_revision: null,
      payload,
    })
    await asSystem()
    expect(
      await scalar<number>(`select count(*)::int result from ${schema}.quests where id = $1`, [
        quest,
      ]),
    ).toBe(0)
    expect(await t.decide(t.dm, queued.id)).toMatchObject({ status: 'approved' })
    await asSystem()
    expect(
      await scalar<Json>(
        `select jsonb_build_object('title', title, 'published', published) result from ${schema}.quests where id = $1`,
        [quest],
      ),
    ).toEqual({ title: 'The duke', published: true })
  })

  it('runs every DM kind through its own RPC once approved', async () => {
    const t = await table(schema)
    await asUser(t.dm)
    const encounter = (
      await scalar<Json>(`select ${schema}.create_encounter($1,'Bridge',$2) result`, [
        t.c,
        randomUUID(),
      ])
    ).encounter_id
    const cases: [string, string, string, Json][] = [
      [
        'add_to_encounter',
        'encounters',
        'add_combatants',
        { encounter, entries: [{ kind: 'npc', name: 'Goblin', count: 11, max_hp: 7 }] },
      ],
      [
        'save_person',
        'story',
        'save_person',
        {
          person: randomUUID(),
          expected_revision: null,
          payload: {
            name: 'Duke Varo',
            aliases: [],
            role: 'Lord of the bridge',
            faction: '',
            place: '',
            played_by: '',
            shape: 'circle',
            size: 2,
            first_episode: null,
            dm_only: false,
          },
        },
      ],
      [
        'add_live_note',
        'story',
        'live_note',
        {
          note: randomUUID(),
          payload: {
            kind: 'text',
            body: 'They crossed.',
            dm_only: false,
            noted_at: new Date().toISOString(),
          },
        },
      ],
      [
        'save_glossary_entry',
        'homebrew',
        'glossary_entry',
        {
          entry: randomUUID(),
          expected_revision: null,
          payload: {
            category: 'rule',
            name: 'Bridge toll',
            aliases: [],
            summary: 'One silver.',
            body: '',
            facts: [],
            srd_ref: null,
          },
        },
      ],
    ]
    for (const [tool, toolset, kind, call] of cases) {
      const queued = await t.queueAs(t.dm, tool, toolset, kind, call)
      expect(queued, kind).toMatchObject({ status: 'pending' })
      expect(await t.decide(t.dm, queued.id), kind).toMatchObject({ status: 'approved' })
    }
    await asSystem()
    expect(
      await scalar<number>(
        `select count(*)::int result from ${schema}.encounter_combatants where encounter_id = $1`,
        [encounter],
      ),
    ).toBe(11)
  })

  it('keeps DM kinds away from Players and from the wrong tool or toolset', async () => {
    const t = await table(schema)
    const call = { quest: randomUUID(), expected_revision: null, payload: {} }
    // A Player's connection holds no DM toolset: the gate refuses before anything is queued.
    expect(await t.queueAs(t.player, 'save_quest', 'story', 'save_quest', call)).toMatchObject({
      status: 'toolset_not_granted',
    })
    // The DM's call of another tool or toolset cannot queue the kind.
    await expect(t.queueAs(t.dm, 'save_person', 'story', 'save_quest', call)).rejects.toThrow(
      /Invalid request/,
    )
    await expect(t.queueAs(t.dm, 'save_quest', 'homebrew', 'save_quest', call)).rejects.toThrow(
      /Invalid request|toolset/,
    )
    // A malformed call never queues.
    await expect(
      t.queueAs(t.dm, 'save_quest', 'story', 'save_quest', { quest: randomUUID() }),
    ).rejects.toThrow(/Invalid request/)
  })

  it('shows the DM the full text Players will read, from the call itself', async () => {
    const t = await table(schema)
    const body = 'x'.repeat(3000) + ' the lich is the duke'
    const queued = await t.queueAs(t.dm, 'save_glossary_entry', 'homebrew', 'glossary_entry', {
      entry: randomUUID(),
      expected_revision: null,
      payload: {
        category: 'rule',
        name: 'Bridge toll',
        aliases: ['Toll'],
        summary: 'One silver.',
        body,
        facts: [{ label: 'Cost', value: '1 sp' }],
        srd_ref: null,
      },
    })
    await asUser(t.dm)
    const [pending] = await scalar<Json[]>(`select ${schema}.mcp_my_pending($1) result`, [t.c])
    expect(pending!.id).toBe(queued.id)
    expect(pending!.preview).toEqual({
      visible_to_players: true,
      fields: [
        { label: 'Category', value: 'rule' },
        { label: 'Name', value: 'Bridge toll' },
        { label: 'Also known as', value: 'Toll' },
        { label: 'Summary', value: 'One silver.' },
        { label: 'Text', value: body },
        { label: 'Fact', value: 'Cost: 1 sp' },
      ],
    })
  })

  it('joins two people with a thread, and never writes into another campaign', async () => {
    const t = await table(schema)
    await asUser(t.dm)
    const people = [randomUUID(), randomUUID()]
    for (const [i, person] of people.entries())
      await db.query(`select ${schema}.save_chronicle_person($1,$2,null,$3)`, [
        t.c,
        person,
        {
          name: `Person ${i}`,
          aliases: [],
          role: '',
          faction: '',
          place: '',
          played_by: '',
          shape: 'circle',
          size: 2,
          first_episode: null,
          dm_only: false,
        },
      ])
    const map = await scalar<Json>(`select ${schema}.get_chronicle_map($1,'en') result`, [t.c])
    const kind = (map.kinds as Json[])[0]!.id
    const queued = await t.queueAs(t.dm, 'save_thread', 'story', 'save_thread', {
      thread: randomUUID(),
      payload: {
        from_person: people[0],
        to_person: people[1],
        kind_id: kind,
        motive: 'Old debt',
        certainty: 'confirmed',
        from_episode: 1,
        until_episode: null,
        picture_id: null,
        dm_only: false,
      },
    })
    await asUser(t.dm)
    const [pending] = await scalar<Json[]>(`select ${schema}.mcp_my_pending($1) result`, [t.c])
    expect((pending!.preview as Json).fields).toEqual(
      expect.arrayContaining([
        { label: 'From', value: 'Person 0' },
        { label: 'To', value: 'Person 1' },
        { label: 'Motive', value: 'Old debt' },
      ]),
    )
    expect(await t.decide(t.dm, queued.id)).toMatchObject({ status: 'approved' })
    // A quest id of another campaign is refused when the change runs.
    const otherDm = await user('otherdm')
    await asUser(otherDm)
    const other = await scalar<string>(`select ${schema}.create_campaign('Other') result`)
    const foreign = randomUUID()
    await db.query(`select ${schema}.save_quest($1,$2,null,$3)`, [
      other,
      foreign,
      {
        title: 'Theirs',
        summary: '',
        status: 'active',
        published: false,
        note: '',
        objectives: [],
      },
    ])
    const hijack = await t.queueAs(t.dm, 'save_quest', 'story', 'save_quest', {
      quest: foreign,
      expected_revision: 1,
      payload: {
        title: 'Mine now',
        summary: '',
        status: 'active',
        published: true,
        note: '',
        objectives: [],
      },
    })
    expect(await t.decide(t.dm, hijack.id)).toMatchObject({ status: 'failed' })
    await asSystem()
    expect(
      await scalar<string>(`select title result from ${schema}.quests where id = $1`, [foreign]),
    ).toBe('Theirs')
  })

  it('every kind has a shape check, a run and a preview', async () => {
    await asSystem()
    const kinds = await db.query<{ kind: string }>(
      `select kind from ${schema === 'pre' ? 'pre_private' : 'private'}.mcp_kinds order by 1`,
    )
    const source = (fn: string) =>
      scalar<string>(
        `select pg_get_functiondef(p.oid) result from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = $1 and p.proname = $2`,
        [schema === 'pre' ? 'pre_private' : 'private', fn],
      )
    // Since RYT-242 each function handles its newest kinds and hands the rest to its `_base` body.
    const both = async (fn: string) =>
      (await source(fn)) + ((await source(`${fn}_base`).catch(() => '')) ?? '')
    const valid = await both('mcp_call_valid')
    const execute = await both('mcp_execute')
    const preview = await both('mcp_pending_preview')
    // A branch, not a mention: the kind must appear in the list of a `when`.
    const branch = (source: string, kind: string) =>
      new RegExp(`when\\s+(?:'[a-z_]+',\\s*)*'${kind}'(?:,\\s*'[a-z_]+')*\\s+then`).test(source)
    for (const { kind } of kinds.rows) {
      expect(branch(valid, kind), `call_valid ${kind}`).toBe(true)
      expect(branch(execute, kind), `execute ${kind}`).toBe(true)
      expect(branch(preview, kind), `preview ${kind}`).toBe(true)
    }
  })
})
