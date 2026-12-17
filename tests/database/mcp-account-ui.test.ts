import { PGlite } from '@electric-sql/pglite'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-237 (ADR 067): what the account screens read: campaign choices and super-admin usage.
const migration = '20270201120000_mcp_account_ui.sql'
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
  const arin = await scalar<string>(`select ${schema}.create_own_character($1,'Arin',$2) result`, [
    c,
    randomUUID(),
  ])
  await asUser(dm)
  await db.query(`select ${schema}.mcp_set_campaign_access($1,true,true,0)`, [c])
  const all = [
    'combat',
    'economy',
    'characters',
    'items',
    'reveal',
    'encounters',
    'story',
    'homebrew',
  ]
  await connect(schema, dm, [c], all)
  await connect(schema, player, [c], ['player'])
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
  /** Queues a change as the DM's AI and approves it as the DM. */
  const run = async (tool: string, toolset: string, kind: string, call: Json) => {
    const queued = await queueAs(dm, tool, toolset, kind, call)
    expect(queued, kind).toMatchObject({ status: 'pending' })
    await asUser(dm)
    return scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id])
  }
  const gold = async () => {
    await asSystem()
    return scalar<number>(
      `select gold::int result from ${schema}.character_resources where character_id = $1`,
      [arin],
    )
  }
  return { dm, player, c, arin, queueAs, run, gold }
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

describe.each(schemas)('%s: account screens of Your AI', (schema) => {
  it("lists only the caller's campaigns, with the DM's switch for their role", async () => {
    const t = await table(schema)
    await asUser(t.player)
    const choices = await scalar<Json[]>(`select ${schema}.mcp_campaign_choices() result`)
    expect(choices).toEqual([
      { id: t.c, name: 'Astyr', role: 'player', enabled: true, character: 'Arin' },
    ])
    const outsider = await user('outsider')
    await asUser(outsider)
    expect(await scalar<Json[]>(`select ${schema}.mcp_campaign_choices() result`)).toEqual([])
    await asServer(t.player)
    await expect(db.query(`select ${schema}.mcp_campaign_choices()`)).rejects.toThrow()
    await asSystem()
    await db.exec('set role anon')
    await expect(db.query(`select ${schema}.mcp_campaign_choices()`)).rejects.toThrow(
      /permission denied/,
    )
    await expect(db.query(`select ${schema}.mcp_usage(7)`)).rejects.toThrow(/permission denied/)
    await asSystem()
    for (const fn of ['mcp_campaign_choices()', 'mcp_usage(integer)'])
      expect(
        await scalar<boolean>(`select has_function_privilege('anon', $1, 'execute') result`, [
          `${schema}.${fn}`,
        ]),
      ).toBe(false)
  })

  it("lets admin access use the DM's External AI panel as the DM does", async () => {
    const t = await table(schema)
    const priv = schema === 'pre' ? 'pre_private' : 'private'
    const admin = await user('admin')
    await asSystem()
    await db.query(`insert into ${priv}.super_admins(user_id) values ($1)`, [admin])
    await asUser(admin)
    // Without an open admin access a super admin reads and changes nothing in the campaign.
    await expect(db.query(`select ${schema}.mcp_campaign_settings($1)`, [t.c])).rejects.toThrow(
      /Forbidden/,
    )
    await expect(
      db.query(`select ${schema}.mcp_set_campaign_access($1,false,false,1)`, [t.c]),
    ).rejects.toThrow(/Forbidden/)
    await db.query(`select ${schema}.admin_enter_campaign($1)`, [t.c])
    const read = await scalar<Json>(`select ${schema}.mcp_campaign_settings($1) result`, [t.c])
    expect(read).toMatchObject({ dm_enabled: true, players_enabled: true, revision: 1 })
    const connections = read.connections as Json[]
    expect(connections).toHaveLength(2)
    expect(
      await scalar(`select ${schema}.mcp_set_campaign_access($1,true,false,1) result`, [t.c]),
    ).toBe(2)
    const player = connections.find((c) => c.role === 'player')!.id
    expect(
      await scalar(`select ${schema}.mcp_cut_campaign_connection($1,$2) result`, [t.c, player]),
    ).toBe(true)
    await asSystem()
    expect(
      await scalar(
        `select updated_by result from ${priv}.mcp_campaign_access where campaign_id = $1`,
        [t.c],
      ),
    ).toBe(admin)
    // An AI app token of the super admin reaches nothing through admin access: the panel is
    // first party, and the gate and the scope count only campaigns where they hold a seat.
    await asServer(admin)
    await expect(db.query(`select ${schema}.mcp_campaign_settings($1)`, [t.c])).rejects.toThrow(
      /Forbidden/,
    )
    await asUser(admin)
    const own = await scalar<string>(`select ${schema}.create_campaign('Own table') result`)
    await db.query(`select ${schema}.mcp_set_campaign_access($1,true,false,0)`, [own])
    const adminConnection = await connect(schema, admin, [own], ['encounters'])
    await asServer(admin)
    expect(
      await scalar<Json>(`select ${schema}.mcp_begin('quests','core',$1,false,null) result`, [t.c]),
    ).toMatchObject({ status: 'campaign_not_granted' })
    await asUser(admin)
    await expect(
      db.query(`select ${schema}.mcp_update_connection($1,$2,$3)`, [
        adminConnection,
        [own, t.c],
        ['encounters'],
      ]),
    ).rejects.toThrow(/Campaign unavailable/)
    // Players, outsiders and the DM of another campaign still reach nothing.
    const otherDm = await user('other-dm')
    await asUser(otherDm)
    await db.query(`select ${schema}.create_campaign('Elsewhere')`)
    for (const who of [t.player, await user('outsider'), otherDm]) {
      await asUser(who)
      for (const [sql, args] of [
        [`select ${schema}.mcp_campaign_settings($1)`, [t.c]],
        [`select ${schema}.mcp_set_campaign_access($1,true,true,2)`, [t.c]],
        [`select ${schema}.mcp_cut_campaign_connection($1,$2)`, [t.c, player]],
      ] as const)
        await expect(db.query(sql, [...args])).rejects.toThrow(/Forbidden/)
    }
    // Leaving closes it again.
    await asUser(admin)
    await db.query(`select ${schema}.admin_exit_campaign($1)`, [t.c])
    await expect(db.query(`select ${schema}.mcp_campaign_settings($1)`, [t.c])).rejects.toThrow(
      /Forbidden/,
    )
    // An access past its expiry closes it too, without an exit.
    await db.query(`select ${schema}.admin_enter_campaign($1)`, [t.c])
    await scalar(`select ${schema}.mcp_campaign_settings($1) result`, [t.c])
    await asSystem()
    await db.query(
      `update ${priv}.admin_campaign_access set started_at = now() - interval '3 hours',
         expires_at = now() - interval '1 hour' where campaign_id = $1 and user_id = $2 and ended_at is null`,
      [t.c, admin],
    )
    await asUser(admin)
    for (const [sql, args] of [
      [`select ${schema}.mcp_campaign_settings($1)`, [t.c]],
      [`select ${schema}.mcp_set_campaign_access($1,false,false,2)`, [t.c]],
      [`select ${schema}.mcp_cut_campaign_connection($1,$2)`, [t.c, player]],
    ] as const)
      await expect(db.query(sql, [...args])).rejects.toThrow(/Forbidden/)
    // Anonymous callers cannot even call the panel.
    await asSystem()
    await db.exec('set role anon')
    for (const [sql, args] of [
      [`select ${schema}.mcp_campaign_settings($1)`, [t.c]],
      [`select ${schema}.mcp_set_campaign_access($1,false,false,2)`, [t.c]],
      [`select ${schema}.mcp_cut_campaign_connection($1,$2)`, [t.c, player]],
    ] as const)
      await expect(db.query(sql, [...args])).rejects.toThrow(/permission denied/)
  })

  it('gives super admins counts per tool and campaign, and nobody else anything', async () => {
    const t = await table(schema)
    await t.queueAs(t.dm, 'set_party_level', 'characters', 'party_level', { level: 3 })
    await asServer(t.player)
    await scalar(`select ${schema}.mcp_begin('my_character','player',$1,false,null) result`, [t.c])
    for (const who of [t.dm, t.player, await user('outsider')]) {
      await asUser(who)
      await expect(db.query(`select ${schema}.mcp_usage(7)`)).rejects.toThrow(/Forbidden/)
    }
    const admin = await user('admin')
    await asSystem()
    await db.query(
      `insert into ${schema === 'pre' ? 'pre_private' : 'private'}.super_admins(user_id) values ($1)`,
      [admin],
    )
    await asServer(admin)
    await expect(db.query(`select ${schema}.mcp_usage(7)`)).rejects.toThrow()
    await asUser(admin)
    await expect(db.query(`select ${schema}.mcp_usage(0)`)).rejects.toThrow(/Invalid request/)
    const usage = await scalar<Json>(`select ${schema}.mcp_usage(7) result`)
    expect(usage).toMatchObject({ members: expect.any(Number), connections: expect.any(Number) })
    // Every test in this file connects members; this one connects two of its own.
    expect(usage.members).toBeGreaterThanOrEqual(2)
    const rows = usage.rows as Json[]
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tool: 'set_party_level',
          campaign_name: 'Astyr',
          calls: 1,
          pending: 1,
        }),
        expect.objectContaining({ tool: 'my_character', campaign_name: 'Astyr', calls: 1 }),
      ]),
    )
    for (const row of rows)
      expect(Object.keys(row).sort()).toEqual([
        'calls',
        'campaign_id',
        'campaign_name',
        'errors',
        'last_at',
        'ok',
        'pending',
        'rate_limited',
        'refused',
        'tool',
        'toolset',
      ])
  })
})
