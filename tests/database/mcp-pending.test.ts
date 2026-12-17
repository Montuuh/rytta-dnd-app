import { PGlite } from '@electric-sql/pglite'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-234 (ADR 067, decision 5): sensitive changes an AI asks for wait for the member, who
// approves (the same RPC runs with their session) or rejects them in Rytta.
const migration = '20270129120000_mcp_pending_actions.sql'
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
const asAnon = async () => {
  await db.exec('reset role; set role anon')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
  await setClaims({ role: 'anon' }, {})
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
  await setClaims({}, {})
}
const scalar = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
const fails = async (sql: string, args: unknown[], pattern: RegExp) =>
  expect(db.query(sql, args)).rejects.toThrow(pattern)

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
    player = await user('player'),
    peer = await user('peer'),
    outsider = await user('outsider')
  await asUser(dm)
  const c = await scalar<string>(`select ${schema}.create_campaign('Astyr') result`)
  for (const who of [player, peer]) {
    await asUser(dm)
    const invitation = await scalar(`select ${schema}.invite_campaign_member($1,$2) result`, [
      c,
      emails.get(who),
    ])
    await asUser(who)
    await db.query(`select ${schema}.respond_campaign_invitation($1,true)`, [invitation])
  }
  await asUser(player)
  const arin = await scalar<string>(`select ${schema}.create_own_character($1,'Arin',$2) result`, [
    c,
    randomUUID(),
  ])
  await asSystem()
  const potion = randomUUID()
  await db.query(
    `insert into ${schema}.item_definitions(id,campaign_id,name,category,origin,created_by) values ($1,$2,'Potion of Healing','consumable','dm',$3)`,
    [potion, c, dm],
  )
  const stack = await scalar<string>(
    `insert into ${schema}.inventory_items(campaign_id,character_id,definition_id,quantity,source) values ($1,$2,$3,3,'dm') returning id result`,
    [c, arin, potion],
  )
  await asUser(dm)
  await db.query(`select ${schema}.mcp_set_campaign_access($1,true,true,0)`, [c])
  const connection = await connect(schema, player, [c], ['player'])
  const tools: Json = {
    use_item: 'use_item',
    checkout: 'buy_from_shop',
    invite_trade: 'invite_trade',
  }
  /** The server opens a call for `who` and queues a change in it. */
  const queueAs = async (
    who: string,
    kind: string,
    call: Json,
    toolset = 'player',
    tool = String(tools[kind] ?? 'use_item'),
  ) => {
    await asServer(who)
    const begun = await scalar<Json>(`select ${schema}.mcp_begin($1,$2,$3,true,null) result`, [
      tool,
      toolset,
      c,
    ])
    expect(begun.status).toBe('ok')
    return scalar<Json>(`select ${schema}.mcp_queue($1,$2,$3,$4) result`, [
      begun.action,
      kind,
      { title: 'A change', lines: [] },
      call,
    ])
  }
  const quantity = async () => {
    await asSystem()
    return scalar<number>(`select quantity result from ${schema}.inventory_items where id = $1`, [
      stack,
    ])
  }
  const revision = async () => {
    await asSystem()
    return scalar<number>(
      `select revision::int result from ${schema}.inventory_items where id = $1`,
      [stack],
    )
  }
  return {
    dm,
    player,
    peer,
    outsider,
    c,
    arin,
    stack,
    potion,
    connection,
    queueAs,
    quantity,
    revision,
  }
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

describe.each(schemas)('%s: pending changes', (schema) => {
  it('waits for the member, who approves it: the RPC runs once with their session', async () => {
    const t = await table(schema)
    const queued = await t.queueAs(t.player, 'use_item', {
      item: t.stack,
      expected_revision: await t.revision(),
      amount: 1,
    })
    expect(queued).toMatchObject({ status: 'pending' })
    expect(await t.quantity()).toBe(3)
    await asSystem()
    expect(
      await scalar(
        `select revision::int result from ${schema}.mcp_pending_signals where user_id = $1`,
        [t.player],
      ),
    ).toBe(1)
    await asUser(t.player)
    const mine = await scalar<Json[]>(`select ${schema}.mcp_my_pending($1) result`, [t.c])
    expect(mine).toEqual([
      expect.objectContaining({
        id: queued.id,
        kind: 'use_item',
        status: 'pending',
        client_name: 'Claude',
        campaign_name: 'Astyr',
      }),
    ])
    // Nobody else sees or decides it.
    for (const who of [t.dm, t.peer, t.outsider]) {
      await asUser(who)
      expect(await scalar(`select ${schema}.mcp_my_pending(null) result`)).toEqual([])
      await fails(`select ${schema}.mcp_decide($1,true)`, [queued.id], /Pending change unavailable/)
    }
    await asUser(t.player)
    const decided = await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id])
    expect(decided).toMatchObject({ status: 'approved' })
    expect(await t.quantity()).toBe(2)
    // Deciding again changes nothing.
    await asUser(t.player)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id]),
    ).toMatchObject({ status: 'approved' })
    expect(await t.quantity()).toBe(2)
    // The server reads the outcome inside a new call of the same connection.
    await asServer(t.player)
    const begun = await scalar<Json>(
      `select ${schema}.mcp_begin('pending_change','core',$1,false,null) result`,
      [t.c],
    )
    expect(
      await scalar<Json>(`select ${schema}.mcp_pending_status($1,$2) result`, [
        begun.action,
        queued.id,
      ]),
    ).toMatchObject({ status: 'approved' })
  })

  it('does nothing when rejected, expired, stale or no longer allowed', async () => {
    const t = await table(schema)
    const call = async () => ({ item: t.stack, expected_revision: await t.revision(), amount: 1 })
    const rejected = await t.queueAs(t.player, 'use_item', await call())
    await asUser(t.player)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,false) result`, [rejected.id]),
    ).toMatchObject({
      status: 'rejected',
    })
    const expired = await t.queueAs(t.player, 'use_item', await call())
    await asSystem()
    await db.query(
      `update ${schema === 'pre' ? 'pre_private' : 'private'}.mcp_pending set expires_at = now() - interval '1 minute' where id = $1`,
      [expired.id],
    )
    await asUser(t.player)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [expired.id]),
    ).toMatchObject({
      status: 'expired',
    })
    const stale = await t.queueAs(t.player, 'use_item', {
      ...(await call()),
      expected_revision: 999,
    })
    await asUser(t.player)
    const failed = await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [stale.id])
    expect(failed.status).toBe('failed')
    expect(String(failed.error)).not.toBe('')
    // The DM switches the AI off for Players before the member approves.
    const switched = await t.queueAs(t.player, 'use_item', await call())
    await asUser(t.dm)
    await db.query(`select ${schema}.mcp_set_campaign_access($1,true,false,1)`, [t.c])
    await asUser(t.player)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [switched.id]),
    ).toMatchObject({
      status: 'failed',
      error: 'The connection no longer allows this change',
    })
    expect(await t.quantity()).toBe(3)
  })

  it('accepts only well-formed changes of the toolset that opened the call', async () => {
    const t = await table(schema)
    const call = { item: t.stack, expected_revision: 0, amount: 1 }
    await expect(t.queueAs(t.player, 'use_item', { item: t.stack })).rejects.toThrow(
      /Invalid request/,
    )
    await expect(t.queueAs(t.player, 'unknown_kind', call)).rejects.toThrow(/Invalid request/)
    await expect(t.queueAs(t.player, 'use_item', call, 'core')).rejects.toThrow(/Invalid request/)
    // The call is consumed: a second change in the same call is refused.
    await asServer(t.player)
    const begun = await scalar<Json>(
      `select ${schema}.mcp_begin('use_item','player',$1,true,null) result`,
      [t.c],
    )
    await db.query(`select ${schema}.mcp_queue($1,'use_item',$2,$3)`, [
      begun.action,
      { title: 'x', lines: [] },
      call,
    ])
    await fails(
      `select ${schema}.mcp_queue($1,'use_item',$2,$3)`,
      [begun.action, { title: 'x', lines: [] }, call],
      /Forbidden/,
    )
    // A checkout reaches the real RPC, which refuses an unknown listing: the change fails cleanly.
    const checkout = await t.queueAs(t.player, 'checkout', {
      shop: randomUUID(),
      character: t.arin,
      lines: [{ listing_id: randomUUID(), quantity: 1, unit_price: 1 }],
      note: null,
    })
    await asUser(t.player)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [checkout.id]),
    ).toMatchObject({
      status: 'failed',
    })
  })

  it('keeps queueing and status to the server, and deciding to the member', async () => {
    const t = await table(schema)
    const queued = await t.queueAs(t.player, 'use_item', {
      item: t.stack,
      expected_revision: 0,
      amount: 1,
    })
    // Rytta's own session cannot queue; the server cannot decide or list.
    await asUser(t.player)
    await fails(
      `select ${schema}.mcp_queue($1,'use_item',$2,$3)`,
      [randomUUID(), { title: 'x', lines: [] }, { item: t.stack, expected_revision: 0, amount: 1 }],
      /Forbidden/,
    )
    await asServer(t.player)
    for (const sql of [
      `select ${schema}.mcp_decide('${queued.id}',true)`,
      `select ${schema}.mcp_my_pending(null)`,
    ])
      await fails(sql, [], /Forbidden/)
    // Another member's server call cannot read this change.
    const other = await connect(schema, t.peer, [t.c], ['player'])
    expect(other).toBeTruthy()
    await asServer(t.peer)
    const begun = await scalar<Json>(
      `select ${schema}.mcp_begin('pending_change','core',$1,false,null) result`,
      [t.c],
    )
    await fails(
      `select ${schema}.mcp_pending_status($1,$2)`,
      [begun.action, queued.id],
      /Pending change unavailable/,
    )
    await asAnon()
    await fails(`select ${schema}.mcp_my_pending(null)`, [], /permission denied/)
  })

  it('keeps the signal private and out of reach of OAuth tokens', async () => {
    const t = await table(schema)
    await t.queueAs(t.player, 'use_item', { item: t.stack, expected_revision: 0, amount: 1 })
    const count = () =>
      scalar<number>(`select count(*)::int result from ${schema}.mcp_pending_signals`)
    await asUser(t.player)
    expect(await count()).toBe(1)
    await asUser(t.peer)
    expect(await count()).toBe(0)
    await asUser(t.player)
    await setClaims({ sub: t.player, role: 'authenticated', client_id: claude }, {})
    expect(await count()).toBe(0)
  })

  it('buys at the prices the member saw, and refuses a purchase whose price changed', async () => {
    const t = await table(schema)
    await asUser(t.dm)
    const shop = await scalar<string>(`select ${schema}.save_shop($1,null,null,$2,$3) result`, [
      t.c,
      { name: 'Market', visibility: 'party', mode: 'auto', resale_percent: 50 },
      randomUUID(),
    ])
    const listing = await scalar<string>(
      `select ${schema}.save_listing($1,$2,null,null,$3,$4) result`,
      [t.c, shop, { definition_id: t.potion, price: 10 }, randomUUID()],
    )
    await asSystem()
    // Gold changes only with its journal row (RYT-211).
    await db.query(
      `select ${schema === 'pre' ? 'pre_private' : 'private'}.move_gold(campaign_id, character_id, 100 - gold, 'manual', null)
         from ${schema}.character_resources where character_id = $1 and gold <> 100`,
      [t.arin],
    )
    const gold = async () => {
      await asSystem()
      return scalar<number>(
        `select gold::int result from ${schema}.character_resources where character_id = $1`,
        [t.arin],
      )
    }
    const buy = (price: number) =>
      t.queueAs(t.player, 'checkout', {
        shop,
        character: t.arin,
        lines: [{ listing_id: listing, quantity: 2, unit_price: price }],
        note: null,
      })
    const fair = await buy(10)
    await asUser(t.player)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [fair.id]),
    ).toMatchObject({
      status: 'approved',
    })
    expect(await gold()).toBe(80)
    await asSystem()
    expect(
      await scalar<number>(
        `select sum(quantity)::int result from ${schema}.inventory_items where character_id = $1 and definition_id = $2`,
        [t.arin, t.potion],
      ),
    ).toBe(5)
    const stale = await buy(5)
    await asUser(t.player)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [stale.id]),
    ).toMatchObject({
      status: 'failed',
      error: 'Price changed',
    })
    expect(await gold()).toBe(80)
  })

  it("writes only the prose of a started sheet of the member's own character", async () => {
    const t = await table(schema)
    const revision = async () => {
      await asSystem()
      return scalar<number>(
        `select revision::int result from ${schema}.character_sheets where character_id = $1`,
        [t.arin],
      )
    }
    const prose = (fields: Json) =>
      db.query(`select ${schema}.save_sheet_prose($1,$2,$3,$4,$5)`, [
        t.c,
        t.arin,
        0,
        fields,
        randomUUID(),
      ])
    await asUser(t.player)
    await expect(prose({ appearance: 'Tall' })).rejects.toThrow(/Sheet not started/)
    const draft = await revision()
    await asUser(t.player)
    await db.query(`select ${schema}.save_character_sheet($1,$2,$3,3,20,14,$4,true,$5)`, [
      t.c,
      t.arin,
      draft,
      { classKey: 'wizard', classLabel: 'Wizard', notes: 'old' },
      randomUUID(),
    ])
    const current = await revision()
    await asUser(t.player)
    await db.query(`select ${schema}.save_sheet_prose($1,$2,$3,$4,$5)`, [
      t.c,
      t.arin,
      current,
      { appearance: 'Tall', notes: 'new' },
      randomUUID(),
    ])
    await asSystem()
    const sheet = await scalar<Json>(
      `select jsonb_build_object('level', level, 'max_hp', max_hp, 'build', build) result from ${schema}.character_sheets where character_id = $1`,
      [t.arin],
    )
    expect(sheet).toMatchObject({
      level: 3,
      max_hp: 20,
      build: { classKey: 'wizard', appearance: 'Tall', notes: 'new' },
    })
    await asUser(t.player)
    for (const fields of [
      { classKey: 'rogue' },
      { notes: 1 },
      { appearance: 'x'.repeat(2001) },
      {},
    ])
      await expect(prose(fields)).rejects.toThrow(/Invalid request/)
    for (const who of [t.dm, t.peer, t.outsider]) {
      await asUser(who)
      await expect(prose({ appearance: 'Short' })).rejects.toThrow(/Forbidden/)
    }
  })

  it('queues a trade invitation and runs it only once approved', async () => {
    const t = await table(schema)
    await asUser(t.peer)
    const bea = await scalar<string>(`select ${schema}.create_own_character($1,'Bea',$2) result`, [
      t.c,
      randomUUID(),
    ])
    const queued = await t.queueAs(t.player, 'invite_trade', { from: t.arin, to: bea })
    await asSystem()
    expect(
      await scalar<number>(
        `select count(*)::int result from ${schema}.trades where campaign_id = $1`,
        [t.c],
      ),
    ).toBe(0)
    await asUser(t.player)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id]),
    ).toMatchObject({
      status: 'approved',
    })
    await asSystem()
    expect(
      await scalar<number>(
        `select count(*)::int result from ${schema}.trades where campaign_id = $1`,
        [t.c],
      ),
    ).toBe(1)
  })

  it('refuses changes from the wrong tool, other campaigns and revoked grants', async () => {
    const t = await table(schema)
    const call = { item: t.stack, expected_revision: 0, amount: 1 }
    // A call opened for equip_item cannot queue a purchase or a use.
    await expect(t.queueAs(t.player, 'use_item', call, 'player', 'equip_item')).rejects.toThrow(
      /Invalid request/,
    )
    // Without the server key, an OAuth token reaches nothing.
    await asUser(t.player)
    await setClaims({ sub: t.player, role: 'authenticated', client_id: claude }, {})
    await fails(
      `select ${schema}.mcp_queue($1,'use_item',$2,$3)`,
      [randomUUID(), { title: 'x', lines: [] }, call],
      /Forbidden/,
    )
    await fails(
      `select ${schema}.mcp_pending_status($1,$2)`,
      [randomUUID(), randomUUID()],
      /Forbidden/,
    )
    // Revoked in Auth before the member approves: nothing runs.
    const queued = await t.queueAs(t.player, 'use_item', {
      ...call,
      expected_revision: await t.revision(),
    })
    await asSystem()
    await db.query('update auth.oauth_consents set revoked_at = now() where user_id = $1', [
      t.player,
    ])
    await asUser(t.player)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id]),
    ).toMatchObject({
      status: 'failed',
      error: 'The connection no longer allows this change',
    })
    expect(await t.quantity()).toBe(3)
    await asAnon()
    for (const sql of [
      `select ${schema}.mcp_decide('${queued.id}',true)`,
      `select ${schema}.mcp_queue('${queued.id}','use_item','{}','{}')`,
      `select ${schema}.mcp_pending_status('${queued.id}','${queued.id}')`,
      `select ${schema}.save_sheet_prose('${t.c}','${t.arin}',0,'{"notes":"x"}','${queued.id}')`,
    ])
      await fails(sql, [], /permission denied/)
  })

  it("never runs a change on another member's item, and keeps statuses per campaign", async () => {
    const t = await table(schema)
    await asUser(t.peer)
    const bea = await scalar<string>(`select ${schema}.create_own_character($1,'Bea',$2) result`, [
      t.c,
      randomUUID(),
    ])
    await asSystem()
    const beaStack = await scalar<string>(
      `insert into ${schema}.inventory_items(campaign_id,character_id,definition_id,quantity,source) values ($1,$2,$3,2,'dm') returning id result`,
      [t.c, bea, t.potion],
    )
    // Even if a call named someone else's item, it runs as the approving member and is refused.
    const queued = await t.queueAs(t.player, 'use_item', {
      item: beaStack,
      expected_revision: 0,
      amount: 1,
    })
    await asUser(t.player)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id]),
    ).toMatchObject({
      status: 'failed',
      error: 'Forbidden',
    })
    await asSystem()
    expect(
      await scalar<number>(`select quantity result from ${schema}.inventory_items where id = $1`, [
        beaStack,
      ]),
    ).toBe(2)
    // A status of this campaign's change is not readable from a call gated for another campaign.
    await asUser(t.dm)
    const other = await scalar<string>(`select ${schema}.create_campaign('Second') result`)
    const invitation = await scalar(`select ${schema}.invite_campaign_member($1,$2) result`, [
      other,
      emails.get(t.player),
    ])
    await db.query(`select ${schema}.mcp_set_campaign_access($1,true,true,0)`, [other])
    await asUser(t.player)
    await db.query(`select ${schema}.respond_campaign_invitation($1,true)`, [invitation])
    await db.query(`select ${schema}.mcp_update_connection($1,$2,$3)`, [
      t.connection,
      [t.c, other],
      ['player'],
    ])
    await asServer(t.player)
    const elsewhere = await scalar<Json>(
      `select ${schema}.mcp_begin('pending_change','core',$1,false,null) result`,
      [other],
    )
    await fails(
      `select ${schema}.mcp_pending_status($1,$2)`,
      [elsewhere.action, queued.id],
      /Pending change unavailable/,
    )
  })

  it('counts prose length as the app does and leaves absent characters read-only', async () => {
    const t = await table(schema)
    await asSystem()
    const draft = await scalar<number>(
      `select revision::int result from ${schema}.character_sheets where character_id = $1`,
      [t.arin],
    )
    await asUser(t.player)
    await db.query(`select ${schema}.save_character_sheet($1,$2,$3,3,20,14,$4,true,$5)`, [
      t.c,
      t.arin,
      draft,
      { classKey: 'wizard' },
      randomUUID(),
    ])
    const prose = (fields: Json, revision: number) =>
      db.query(`select ${schema}.save_sheet_prose($1,$2,$3,$4,$5)`, [
        t.c,
        t.arin,
        revision,
        fields,
        randomUUID(),
      ])
    // 1,001 emoji are 2,002 UTF-16 units: over the 2,000 limit of appearance.
    await expect(prose({ appearance: '🐉'.repeat(1001) }, draft + 1)).rejects.toThrow(
      /Invalid request/,
    )
    await prose({ appearance: '🐉'.repeat(1000) }, draft + 1)
    await asSystem()
    await db.query(`update ${schema}.characters set absent = true where id = $1`, [t.arin])
    await asUser(t.player)
    await expect(prose({ notes: 'away' }, draft + 2)).rejects.toThrow()
  })
})
