import { PGlite } from '@electric-sql/pglite'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-233 (ADR 067): OAuth tokens reach the database only through the MCP server and inside a
// gated call; connections, the DM's switches, the gate before every tool call and its log.
const migration = '20270128120000_mcp_foundation.sql'
const db = new PGlite()
const schemas = ['public', 'pre'] as const
type Schema = (typeof schemas)[number]
type Json = Record<string, unknown>

const serverKey = 'k'.repeat(16) + randomUUID()
const claude = randomUUID()
const evil = randomUUID()
const desktop = randomUUID()
const twoFaced = randomUUID()
const gemini = randomUUID()
const geminiFaker = randomUUID()
const geminiId = 'user_bound_custom-mcp-52daa21ec0e98956d5f21956'
// Google's Connected Apps Platform registers these six redirect URIs in one request.
const geminiCallbacks = ['', '-sandbox', '-test'].flatMap((host) =>
  ['r', 'a'].map(
    (path) => `https://oauth-redirect${host}.googleusercontent.com/${path}/${geminiId}`,
  ),
)
const claudeCallback = 'https://claude.ai/api/mcp/auth_callback'

/** A session of Rytta itself. */
const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  await db.query(
    "select set_config('request.jwt.claims', $1, false), set_config('request.headers', '{}', false), set_config('request.path', '', false)",
    [JSON.stringify({ sub: id, role: 'authenticated' })],
  )
}
/** An OAuth token of `client`, with or without the server key, on a PostgREST path. */
const asOAuth = async (
  id: string,
  client: string,
  key: string | null = serverKey,
  options: { path?: string; action?: string; profile?: string } = {},
) => {
  await asUser(id)
  const headers: Json = key ? { 'x-rytta-mcp': key } : {}
  if (options.action) headers['x-rytta-mcp-action'] = options.action
  if (options.profile) headers['accept-profile'] = options.profile
  await db.query(
    "select set_config('request.jwt.claims', $1, false), set_config('request.headers', $2, false), set_config('request.path', $3, false)",
    [
      JSON.stringify({ sub: id, role: 'authenticated', client_id: client }),
      JSON.stringify(headers),
      options.path ?? '/rpc/mcp_begin',
    ],
  )
}
const asAnon = async () => {
  await db.exec('reset role; set role anon')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
  await db.query(
    "select set_config('request.jwt.claims', '{\"role\":\"anon\"}', false), set_config('request.headers', '{}', false)",
  )
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
  await db.query(
    "select set_config('request.jwt.claims', '', false), set_config('request.headers', '', false)",
  )
}
const scalar = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
const fails = async (sql: string, args: unknown[], pattern: RegExp) =>
  expect(db.query(sql, args)).rejects.toThrow(pattern)
const priv = (schema: Schema) => (schema === 'pre' ? 'pre_private' : 'private')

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

/** A pending authorization of `client`, bound by Auth to `who`. */
async function authorization(client: string, who: string | null, options: Json = {}) {
  const id = `auth-${randomUUID()}`
  await asSystem()
  await db.query(
    `insert into auth.oauth_authorizations(authorization_id,client_id,user_id,redirect_uri,resource,status,expires_at)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [
      id,
      client,
      who,
      options.redirect ?? claudeCallback,
      options.resource ?? 'https://mcp.rytta.app',
      options.status ?? 'pending',
      options.expires ?? new Date(Date.now() + 600_000).toISOString(),
    ],
  )
  return id
}
const consent = async (who: string, client: string) => {
  await asSystem()
  await db.query(
    'insert into auth.oauth_consents(id,user_id,client_id,scopes,granted_at) values ($1,$2,$3,$4,now())',
    [randomUUID(), who, client, 'email'],
  )
}

async function table(schema: Schema) {
  const dm = await user('dm'),
    player = await user('player'),
    outsider = await user('outsider'),
    otherDm = await user('otherdm')
  await asUser(dm)
  const c = (await scalar(`select ${schema}.create_campaign('Astyr') result`)) as string
  const invitation = await scalar(`select ${schema}.invite_campaign_member($1,$2) result`, [
    c,
    emails.get(player),
  ])
  await asUser(player)
  await db.query(`select ${schema}.respond_campaign_invitation($1,true)`, [invitation])
  await asUser(otherDm)
  const other = (await scalar(`select ${schema}.create_campaign('Elsewhere') result`)) as string
  const setAccess = async (dms: boolean, players: boolean) => {
    await asUser(dm)
    const settings = (await scalar(`select ${schema}.mcp_campaign_settings($1) result`, [
      c,
    ])) as Json
    return scalar(`select ${schema}.mcp_set_campaign_access($1,$2,$3,$4) result`, [
      c,
      dms,
      players,
      settings.revision,
    ])
  }
  const begin = (tool: string, toolset: string, campaign: string | null, write = false) =>
    scalar<Json>(`select ${schema}.mcp_begin($1,$2,$3,$4,null) result`, [
      tool,
      toolset,
      campaign,
      write,
    ])
  return { dm, player, outsider, otherDm, c, other, setAccess, begin }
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
  await db.query(
    `insert into auth.oauth_clients(id,client_name,redirect_uris) values
      ($1,'Claude',$5),($2,'Claude','https://evil.example/cb'),
      ($3,'Desktop app','http://127.0.0.1:33418/callback'),
      ($4,'Claude',$5 || ',https://evil.example/cb'),
      ($6,'Gemini',$7),($8,'Gemini',$7 || ',https://oauth-redirect.googleusercontent.com.evil.example/r/x')`,
    [
      claude,
      evil,
      desktop,
      twoFaced,
      claudeCallback,
      gemini,
      geminiCallbacks.join(','),
      geminiFaker,
    ],
  )
  await db.query('insert into mcp.server_keys(hash) values ($1)', [
    createHash('sha256').update(serverKey).digest('hex'),
  ])
}, 180000)
afterAll(() => db.close())

describe('the OAuth guard', () => {
  it('lets sessions of Rytta through and OAuth tokens only with the server key', async () => {
    const t = await table('public')
    await asUser(t.dm)
    expect(await scalar('select mcp.first_party() result')).toBe(true)
    await db.query('select mcp.check_request()')
    await asOAuth(t.dm, claude, null)
    expect(await scalar('select mcp.oauth_client() result')).toBe(claude)
    expect(await scalar('select mcp.first_party() result')).toBe(false)
    await fails('select mcp.check_request()', [], /accepted only through the MCP server/)
    await asOAuth(t.dm, claude, 'x'.repeat(40))
    await fails('select mcp.check_request()', [], /accepted only through the MCP server/)
    await asOAuth(t.dm, claude)
    expect(await scalar('select mcp.first_party() result')).toBe(true)
    await db.query('select mcp.check_request()')
    // Claims that are not JSON never pass as first party.
    await asUser(t.dm)
    await db.query("select set_config('request.jwt.claims', 'not json', false)")
    expect(await scalar('select mcp.first_party() result')).toBe(false)
  })

  it('lets the server past mcp_begin only inside a call the gate opened', async () => {
    const t = await table('public')
    await t.setAccess(true, true)
    const id = await authorization(claude, t.dm)
    await asUser(t.dm)
    await db.query('select public.mcp_save_connection($1,$2,$3)', [id, [t.c], ['bestiary']])
    await consent(t.dm, claude)
    await asOAuth(t.dm, claude, serverKey, { path: '/rpc/save_quest' })
    await fails('select mcp.check_request()', [], /No open MCP call/)
    await asOAuth(t.dm, claude, serverKey, { path: '/rpc/save_quest', action: 'not-a-uuid' })
    await fails('select mcp.check_request()', [], /No open MCP call/)
    await asOAuth(t.dm, claude)
    const call = await t.begin('save_creature', 'bestiary', t.c, true)
    await asOAuth(t.dm, claude, serverKey, { path: '/rpc/save_quest', action: String(call.action) })
    await db.query('select mcp.check_request()')
    // Another member cannot borrow the call.
    await asOAuth(t.player, claude, serverKey, {
      path: '/rpc/save_quest',
      action: String(call.action),
    })
    await fails('select mcp.check_request()', [], /No open MCP call/)
    // Once finished, the call is closed.
    await asOAuth(t.dm, claude, serverKey, { path: '/rpc/mcp_finish', action: String(call.action) })
    await db.query('select public.mcp_finish($1,$2,null)', [call.action, 'ok'])
    await asOAuth(t.dm, claude, serverKey, { path: '/rpc/save_quest', action: String(call.action) })
    await fails('select mcp.check_request()', [], /No open MCP call/)
    // A call opened in production does not open PRE, and the other way round.
    await asOAuth(t.dm, claude)
    const second = await t.begin('save_creature', 'bestiary', t.c, true)
    await asOAuth(t.dm, claude, serverKey, {
      path: '/rpc/save_quest',
      action: String(second.action),
      profile: 'pre',
    })
    await fails('select mcp.check_request()', [], /No open MCP call/)
    // Listing the tools opens no call.
    await asOAuth(t.dm, claude)
    const listing = await t.begin('list_tools', 'core', null)
    await asOAuth(t.dm, claude, serverKey, {
      path: '/rpc/save_quest',
      action: String(listing.action),
    })
    await fails('select mcp.check_request()', [], /No open MCP call/)
    // A server key that was not registered again for a week stops counting.
    await asSystem()
    await db.query("update mcp.server_keys set registered_at = now() - interval '8 days'")
    await asOAuth(t.dm, claude)
    await fails('select mcp.check_request()', [], /accepted only through the MCP server/)
    await asSystem()
    await db.query('update mcp.server_keys set registered_at = now()')
  })

  it('keeps the server keys and the key check out of reach', async () => {
    const t = await table('public')
    await asUser(t.dm)
    await fails('select * from mcp.server_keys', [], /permission denied/)
    await fails('select mcp.from_server()', [], /permission denied/)
    await fails(`select mcp.open_call($1,$2,'public')`, [randomUUID(), t.dm], /permission denied/)
    await asAnon()
    await db.query('select mcp.check_request()')
    for (const as of [() => asUser(t.dm), asAnon])
      await as().then(() =>
        fails(`select public.mcp_register_server_key($1)`, ['a'.repeat(64)], /permission denied/),
      )
    await asSystem()
    await db.exec('set role service_role')
    await db.query('select public.mcp_register_server_key($1)', ['b'.repeat(64)])
    await db.query('select public.mcp_register_server_key($1)', ['b'.repeat(64)])
    await fails('select public.mcp_register_server_key($1)', ['nothex'], /Invalid request/)
    await asSystem()
    expect(
      await scalar("select count(*)::int result from mcp.server_keys where hash = repeat('b', 64)"),
    ).toBe(1)
  })

  it('refuses OAuth tokens in Storage', async () => {
    const policy = await db.query<{ permissive: string; cmd: string; roles: string[] }>(
      `select permissive, cmd, roles from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'mcp_first_party'`,
    )
    expect(policy.rows).toEqual([
      expect.objectContaining({ permissive: 'RESTRICTIVE', cmd: 'ALL' }),
    ])
    const t = await table('public')
    await asSystem()
    await db.exec(
      "create policy storage_probe on storage.objects for all to authenticated using (bucket_id = 'probe') with check (bucket_id = 'probe')",
    )
    await db.query("insert into storage.objects(bucket_id,name) values ('probe','a.png')")
    const count = () =>
      scalar<number>("select count(*)::int result from storage.objects where bucket_id = 'probe'")
    await asUser(t.dm)
    expect(await count()).toBe(1)
    await asOAuth(t.dm, claude)
    expect(await count()).toBe(0)
    await fails(
      "insert into storage.objects(bucket_id,name) values ('probe','b.png')",
      [],
      /row-level security/,
    )
    await asSystem()
    await db.exec('drop policy storage_probe on storage.objects')
  })

  it.each(schemas)(
    '%s: every realtime table hides its rows from an OAuth token without the key',
    async (schema) => {
      const published = await db.query<{ tablename: string }>(
        // The hosted PRE copy publishes the same tables as public; the test database publishes
        // only public's.
        `select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by 1`,
      )
      const policies = await db.query<{ tablename: string; permissive: string }>(
        `select tablename, permissive from pg_policies where schemaname = $1 and policyname = 'mcp_first_party' order by 1`,
        [schema],
      )
      expect(published.rows.length).toBeGreaterThan(0)
      expect(policies.rows.map((r) => r.tablename)).toEqual(published.rows.map((r) => r.tablename))
      expect(new Set(policies.rows.map((r) => r.permissive))).toEqual(new Set(['RESTRICTIVE']))
      const t = await table(schema)
      await asSystem()
      await db.query(`insert into ${schema}.quest_signals(campaign_id) values ($1)`, [t.c])
      const count = () =>
        scalar<number>(
          `select count(*)::int result from ${schema}.quest_signals where campaign_id = $1`,
          [t.c],
        )
      await asUser(t.dm)
      expect(await count()).toBe(1)
      await asOAuth(t.dm, claude, null)
      expect(await count()).toBe(0)
      await asOAuth(t.dm, claude)
      expect(await count()).toBe(1)
    },
  )
})

describe.each(schemas)('%s: consent and connections', (schema) => {
  it('reads a pending authorization from Auth and offers only switched-on campaigns', async () => {
    const t = await table(schema)
    const id = await authorization(claude, t.player)
    await asUser(t.player)
    let read = (await scalar(`select ${schema}.mcp_authorization($1) result`, [id])) as Json
    expect(read).toMatchObject({
      client_name: 'Claude',
      redirect_origin: 'https://claude.ai',
      origin_label: 'Claude',
      allowed: true,
      expired: false,
      first_time: true,
      current: null,
      resource: 'https://mcp.rytta.app',
    })
    expect(read.campaigns).toEqual([
      expect.objectContaining({ id: t.c, name: 'Astyr', role: 'player', enabled: false }),
    ])
    await fails(
      `select ${schema}.mcp_save_connection($1,$2,$3)`,
      [id, [t.c], ['player']],
      /Campaign unavailable/,
    )
    await t.setAccess(false, true)
    await asUser(t.player)
    read = (await scalar(`select ${schema}.mcp_authorization($1) result`, [id])) as Json
    expect(read.campaigns).toEqual([expect.objectContaining({ id: t.c, enabled: true })])
    await fails(
      `select ${schema}.mcp_save_connection($1,$2,$3)`,
      [id, [t.other], ['player']],
      /Campaign unavailable/,
    )
    // A Player cannot hold DM toolsets, nor the Player set without a Player campaign.
    await fails(
      `select ${schema}.mcp_save_connection($1,$2,$3)`,
      [id, [t.c], ['player', 'bestiary']],
      /Invalid request/,
    )
    await fails(
      `select ${schema}.mcp_save_connection($1,$2,$3)`,
      [id, [], ['player']],
      /Invalid request/,
    )
    const connection = await scalar(`select ${schema}.mcp_save_connection($1,$2,$3) result`, [
      id,
      [t.c],
      ['player'],
    ])
    const mine = (await scalar(`select ${schema}.mcp_my_connections() result`)) as Json[]
    expect(mine).toEqual([
      expect.objectContaining({
        id: connection,
        client_name: 'Claude',
        redirect_origin: 'https://claude.ai',
        toolsets: ['player'],
        campaigns: [expect.objectContaining({ id: t.c, role: 'player', enabled: true })],
      }),
    ])
    // The DM sees it in the campaign; nobody else does.
    await asUser(t.dm)
    const settings = (await scalar(`select ${schema}.mcp_campaign_settings($1) result`, [
      t.c,
    ])) as Json
    expect(settings).toMatchObject({ dm_enabled: false, players_enabled: true, revision: 1 })
    expect(settings.connections).toEqual([
      expect.objectContaining({ id: connection, user_id: t.player, role: 'player' }),
    ])
    for (const who of [t.player, t.outsider, t.otherDm]) {
      await asUser(who)
      await fails(`select ${schema}.mcp_campaign_settings($1)`, [t.c], /Forbidden/)
      await fails(`select ${schema}.mcp_set_campaign_access($1,true,true,1)`, [t.c], /Forbidden/)
      await fails(
        `select ${schema}.mcp_cut_campaign_connection($1,$2)`,
        [t.c, connection],
        /Forbidden/,
      )
    }
    // The connection is not anyone else's to read, change or revoke.
    await asUser(t.outsider)
    expect(await scalar(`select ${schema}.mcp_my_connections() result`)).toEqual([])
    await fails(
      `select ${schema}.mcp_update_connection($1,$2,$3)`,
      [connection, [], []],
      /Connection unavailable/,
    )
    await fails(
      `select ${schema}.mcp_revoke_connection($1)`,
      [connection],
      /Connection unavailable/,
    )
  })

  it('refuses unknown redirects, clients with any unknown redirect, and others', async () => {
    const t = await table(schema)
    await t.setAccess(true, true)
    for (const [client, redirect] of [
      [evil, 'https://evil.example/cb'],
      [claude, 'https://claude.ai/api/mcp/auth_callback/x'],
      [claude, 'https://claudeXai/api/mcp/auth_callback'],
      [claude, 'https://claude.ai/api/mcp/auth_callback?next=https://evil.example'],
      [claude, 'https://claude.ai@evil.example/api/mcp/auth_callback'],
      [claude, 'https://claude.ai:8443/api/mcp/auth_callback'],
      [claude, 'http://claude.ai/api/mcp/auth_callback'],
      [claude, 'HTTPS://CLAUDE.AI/api/mcp/auth_callback'],
      [claude, 'https://claude.ai.evil.example/api/mcp/auth_callback'],
      [claude, 'http://localhost.evil.example/cb'],
      [claude, 'https://chatgpt.com/connector/oauth/../../x'],
      // An allowed callback on a client that also registered its own address.
      [twoFaced, claudeCallback],
      [geminiFaker, geminiCallbacks[0]!],
      [gemini, 'https://oauth-redirect.googleusercontent.com/r/../x'],
      // The same hosts serve other Google account linking under ids their developers choose.
      [gemini, 'https://oauth-redirect.googleusercontent.com/r/my-home-action'],
      [gemini, 'https://oauth-redirect.googleusercontent.com/r/user_bound_other-' + geminiId],
      [gemini, 'https://user@oauth-redirect.googleusercontent.com/r/' + geminiId],
      [gemini, 'https://OAUTH-REDIRECT.googleusercontent.com/r/' + geminiId],
      [gemini, 'https://oauth-redirect.googleusercontent.com/r/' + geminiId + '/'],
      [gemini, 'https://oauth-redirect.googleusercontent.com/r/' + geminiId + '#x'],
      [gemini, 'https://oauth-redirect.googleusercontent.com/r/%2e%2e'],
      [gemini, 'https://oauth-redirect.googleusercontent.com/r/a.b'],
      [gemini, 'https://oauth-redirect.googleusercontent.com/x/' + geminiId],
      [gemini, 'https://oauth-redirect.googleusercontent.com/r/' + geminiId + '?next=x'],
      [gemini, 'https://oauth-redirect.googleusercontent.com:444/r/' + geminiId],
      [gemini, 'http://oauth-redirect.googleusercontent.com/r/' + geminiId],
      [gemini, 'https://oauth-redirect-prod.googleusercontent.com/r/' + geminiId],
      [gemini, 'https://evil.example/oauth-redirect.googleusercontent.com/r/' + geminiId],
    ] as const) {
      const id = await authorization(client, t.dm, { redirect })
      await asUser(t.dm)
      const read = (await scalar(`select ${schema}.mcp_authorization($1) result`, [id])) as Json
      expect(read.allowed, redirect).toBe(false)
      await fails(
        `select ${schema}.mcp_save_connection($1,$2,$3)`,
        [id, [t.c], ['bestiary']],
        /Client not allowed/,
      )
    }
    for (const redirect of geminiCallbacks) {
      const google = await authorization(gemini, t.dm, { redirect })
      await asUser(t.dm)
      const read = (await scalar(`select ${schema}.mcp_authorization($1) result`, [google])) as Json
      expect(read, redirect).toMatchObject({ allowed: true, origin_label: 'Gemini' })
    }
    for (const redirect of [
      'http://127.0.0.1:33418/callback',
      'http://localhost:6274/oauth/callback',
    ]) {
      const local = await authorization(desktop, t.dm, { redirect })
      await asUser(t.dm)
      const read = (await scalar(`select ${schema}.mcp_authorization($1) result`, [local])) as Json
      expect(read, redirect).toMatchObject({ allowed: true, origin_label: 'An app on this device' })
    }
    const expired = await authorization(claude, t.dm, {
      expires: new Date(Date.now() - 1000).toISOString(),
    })
    await asUser(t.dm)
    expect(
      ((await scalar(`select ${schema}.mcp_authorization($1) result`, [expired])) as Json).expired,
    ).toBe(true)
    await fails(
      `select ${schema}.mcp_save_connection($1,$2,$3)`,
      [expired, [t.c], ['bestiary']],
      /Authorization expired/,
    )
    // Someone else's authorization, or one Auth has not bound to anyone, is unavailable.
    for (const who of [t.player, null]) {
      const id = await authorization(claude, who)
      await asUser(t.dm)
      await fails(`select ${schema}.mcp_authorization($1)`, [id], /Authorization unavailable/)
      await fails(
        `select ${schema}.mcp_save_connection($1,$2,$3)`,
        [id, [t.c], []],
        /Authorization unavailable/,
      )
    }
    const fresh = await authorization(claude, t.dm)
    await asUser(t.dm)
    for (const toolsets of [['bestiary', 'bestiary'], ['admin'], [null]])
      await fails(
        `select ${schema}.mcp_save_connection($1,$2,$3)`,
        [fresh, [t.c], toolsets],
        /Invalid request/,
      )
  })

  it('never lets an OAuth token or anon reach the consent and DM functions', async () => {
    const t = await table(schema)
    await t.setAccess(true, true)
    const id = await authorization(claude, t.dm)
    for (const key of [null, serverKey]) {
      await asOAuth(t.dm, claude, key)
      for (const [sql, args] of [
        [`select ${schema}.mcp_authorization($1)`, [id]],
        [`select ${schema}.mcp_save_connection($1,$2,$3)`, [id, [t.c], ['bestiary']]],
        [`select ${schema}.mcp_my_connections()`, []],
        [`select ${schema}.mcp_update_connection($1,$2,$3)`, [randomUUID(), [], []]],
        [`select ${schema}.mcp_revoke_connection($1)`, [randomUUID()]],
        [`select ${schema}.mcp_campaign_settings($1)`, [t.c]],
        [`select ${schema}.mcp_set_campaign_access($1,true,true,1)`, [t.c]],
        [`select ${schema}.mcp_cut_campaign_connection($1,$2)`, [t.c, randomUUID()]],
      ] as const)
        await fails(sql, [...args], /Forbidden/)
    }
    await asAnon()
    for (const sql of [
      `select ${schema}.mcp_my_connections()`,
      `select ${schema}.mcp_begin('x_y','core',null,false,null)`,
    ])
      await fails(sql, [], /permission denied/)
  })

  it('shows a campaign the member left as not available, never as unknown', async () => {
    const t = await table(schema)
    await t.setAccess(true, true)
    const id = await authorization(claude, t.player)
    await asUser(t.player)
    await db.query(`select ${schema}.mcp_save_connection($1,$2,$3)`, [id, [t.c], ['player']])
    await asSystem()
    await db.query(
      `update ${schema}.campaign_members set active = false where campaign_id = $1 and user_id = $2`,
      [t.c, t.player],
    )
    await asUser(t.player)
    const mine = (await scalar(`select ${schema}.mcp_my_connections() result`)) as Json[]
    expect(mine[0]!.campaigns).toEqual([
      expect.objectContaining({ id: t.c, role: null, enabled: false }),
    ])
  })

  it('checks the revision of the switches', async () => {
    const t = await table(schema)
    expect(await t.setAccess(true, false)).toBe(1)
    expect(await t.setAccess(true, true)).toBe(2)
    await asUser(t.dm)
    await fails(
      `select ${schema}.mcp_set_campaign_access($1,false,false,1)`,
      [t.c],
      /Revision conflict/,
    )
  })
})

describe.each(schemas)('%s: the gate before every tool call', (schema) => {
  async function connected() {
    const t = await table(schema)
    await t.setAccess(true, true)
    const dmAuth = await authorization(claude, t.dm)
    await asUser(t.dm)
    const dmConnection = await scalar(`select ${schema}.mcp_save_connection($1,$2,$3) result`, [
      dmAuth,
      [t.c],
      ['bestiary', 'economy'],
    ])
    const playerAuth = await authorization(claude, t.player)
    await asUser(t.player)
    const playerConnection = await scalar(`select ${schema}.mcp_save_connection($1,$2,$3) result`, [
      playerAuth,
      [t.c],
      ['player'],
    ])
    await consent(t.dm, claude)
    await consent(t.player, claude)
    return { ...t, dmConnection, playerConnection }
  }

  it('needs the server key, an active Auth grant, an allowed client and a connection', async () => {
    const t = await table(schema)
    await asOAuth(t.dm, claude, null)
    await fails(
      `select ${schema}.mcp_begin('my_campaigns','core',null,false,null)`,
      [],
      /Forbidden/,
    )
    await asUser(t.dm)
    await fails(
      `select ${schema}.mcp_begin('my_campaigns','core',null,false,null)`,
      [],
      /Forbidden/,
    )
    await asOAuth(t.dm, claude)
    await fails(
      `select ${schema}.mcp_begin('my_campaigns','core',null,false,null)`,
      [],
      /Connection revoked/,
    )
    await consent(t.dm, claude)
    await asOAuth(t.dm, claude)
    await fails(
      `select ${schema}.mcp_begin('my_campaigns','core',null,false,null)`,
      [],
      /Connection not set up/,
    )
    // A client that registers an unknown redirect later, or is deleted, is refused.
    await consent(t.dm, twoFaced)
    await asOAuth(t.dm, twoFaced)
    await fails(
      `select ${schema}.mcp_begin('my_campaigns','core',null,false,null)`,
      [],
      /Connection revoked/,
    )
  })

  it('allows the granted campaign, role and toolset, and logs every call', async () => {
    const t = await connected()
    await asOAuth(t.dm, claude)
    expect(await t.begin('my_campaigns', 'core', null)).toMatchObject({
      status: 'ok',
      campaigns: [expect.objectContaining({ id: t.c, role: 'dm', enabled: true })],
    })
    const ok = await t.begin('save_creature', 'bestiary', t.c, true)
    expect(ok).toMatchObject({ status: 'ok', role: 'dm', toolsets: ['bestiary', 'economy'] })
    expect(
      await scalar(`select ${schema}.mcp_finish($1,'ok','creature:1') result`, [ok.action]),
    ).toBe(true)
    // A finished call cannot be finished again, nor by another member.
    expect(await scalar(`select ${schema}.mcp_finish($1,'error',null) result`, [ok.action])).toBe(
      false,
    )
    expect(await t.begin('apply_hp', 'combat', t.c, true)).toMatchObject({
      status: 'toolset_not_granted',
    })
    expect(await t.begin('save_creature', 'bestiary', t.other, true)).toMatchObject({
      status: 'campaign_not_granted',
    })
    expect(await t.begin('save_creature', 'bestiary', null, true)).toMatchObject({
      status: 'campaign_required',
    })
    await asOAuth(t.player, claude)
    expect(await t.begin('propose_item', 'player', t.c, true)).toMatchObject({
      status: 'ok',
      role: 'player',
    })
    expect(await scalar(`select ${schema}.mcp_finish($1,'ok',null) result`, [ok.action])).toBe(
      false,
    )
    expect(await t.begin('save_creature', 'bestiary', t.c, true)).toMatchObject({
      status: 'toolset_not_granted',
    })
    await asSystem()
    const log = await db.query<{ tool: string; outcome: string }>(
      `select a.tool, a.outcome from ${priv(schema)}.mcp_actions a
        join ${priv(schema)}.mcp_connections k on k.id = a.connection_id
       where k.user_id in ($1,$2) order by a.created_at`,
      [t.dm, t.player],
    )
    expect(log.rows.map((r) => `${r.tool}:${r.outcome}`)).toEqual([
      'my_campaigns:started',
      'save_creature:ok',
      'apply_hp:refused',
      'save_creature:refused',
      'save_creature:refused',
      'propose_item:started',
      'save_creature:refused',
    ])
  })

  it('follows the switch, membership, role changes, the DM cut and both revocations', async () => {
    const t = await connected()
    await asOAuth(t.player, claude)
    expect(await t.begin('party', 'core', t.c)).toMatchObject({ status: 'ok' })
    await t.setAccess(true, false)
    await asOAuth(t.player, claude)
    expect(await t.begin('party', 'core', t.c)).toMatchObject({ status: 'switched_off' })
    await t.setAccess(true, true)
    // Promoted to DM, the Player's grant (given as a Player) no longer applies.
    await asSystem()
    await db.query(
      `update ${schema}.campaign_members set role = 'dm' where campaign_id = $1 and user_id = $2`,
      [t.c, t.player],
    )
    await asOAuth(t.player, claude)
    expect(await t.begin('party', 'core', t.c)).toMatchObject({ status: 'campaign_not_granted' })
    await asSystem()
    await db.query(
      `update ${schema}.campaign_members set role = 'player' where campaign_id = $1 and user_id = $2`,
      [t.c, t.player],
    )
    await asUser(t.dm)
    expect(
      await scalar(`select ${schema}.mcp_cut_campaign_connection($1,$2) result`, [
        t.c,
        t.playerConnection,
      ]),
    ).toBe(true)
    await asOAuth(t.player, claude)
    expect(await t.begin('party', 'core', t.c)).toMatchObject({ status: 'campaign_not_granted' })
    // The DM leaves the campaign: their connection no longer reaches it.
    await asSystem()
    await db.query(
      `update ${schema}.campaign_members set active = false where campaign_id = $1 and user_id = $2`,
      [t.c, t.dm],
    )
    await asOAuth(t.dm, claude)
    expect(await t.begin('party', 'core', t.c)).toMatchObject({ status: 'campaign_not_granted' })
    await asSystem()
    await db.query(
      `update ${schema}.campaign_members set active = true where campaign_id = $1 and user_id = $2`,
      [t.c, t.dm],
    )
    // Revoked in Rytta: refused at once, although the access token is still valid.
    await asUser(t.dm)
    expect(
      await scalar(`select ${schema}.mcp_revoke_connection($1) result`, [t.dmConnection]),
    ).toBe(claude)
    await asOAuth(t.dm, claude)
    await fails(
      `select ${schema}.mcp_begin('party','core',$1,false,null)`,
      [t.c],
      /Connection not set up/,
    )
    // Revoked in Auth: refused too.
    await asSystem()
    await db.query('update auth.oauth_consents set revoked_at = now() where user_id = $1', [
      t.player,
    ])
    await asOAuth(t.player, claude)
    await fails(
      `select ${schema}.mcp_begin('party','core',$1,false,null)`,
      [t.c],
      /Connection revoked/,
    )
  })

  it('limits calls and writes per connection and logs a limited client once a minute', async () => {
    const t = await connected()
    await asOAuth(t.dm, claude)
    for (let i = 0; i < 20; i++)
      expect((await t.begin('save_creature', 'bestiary', t.c, true)).status).toBe('ok')
    for (let i = 0; i < 5; i++)
      expect((await t.begin('save_creature', 'bestiary', t.c, true)).status).toBe('rate_limited')
    for (let i = 0; i < 40; i++) expect((await t.begin('party', 'core', t.c)).status).toBe('ok')
    expect((await t.begin('party', 'core', t.c)).status).toBe('rate_limited')
    await asSystem()
    const counts = await db.query<{ outcome: string; n: number }>(
      `select outcome, count(*)::int n from ${priv(schema)}.mcp_actions where connection_id = $1 group by 1 order by 1`,
      [t.dmConnection],
    )
    expect(counts.rows).toEqual([
      { outcome: 'rate_limited', n: 1 },
      { outcome: 'started', n: 60 },
    ])
  })
})
