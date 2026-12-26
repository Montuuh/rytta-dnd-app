import { PGlite } from '@electric-sql/pglite'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-242 (ADR 067, "Pictures"): the DM's AI gives creatures and items pictures, at once when only
// the DM sees them and as a pending change when Players do; rejected pictures leave to the purge.
const migration = '20270209120000_mcp_pictures.sql'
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

const workerKey = randomUUID() + randomUUID()
const uuid = () => randomUUID()
const priv = (schema: Schema) => (schema === 'pre' ? 'pre_private' : 'private')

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
    uuid(),
  ])
  await asUser(dm)
  await db.query(`select ${schema}.mcp_set_campaign_access($1,true,true,0)`, [c])
  await connect(schema, dm, [c], ['bestiary', 'items'])
  const template = (
    await scalar<Json>(`select ${schema}.save_combatant_template($1,null,null,$2,$3) result`, [
      c,
      JSON.stringify({ name: 'Tatre', max_hp: 100 }),
      uuid(),
    ])
  ).id as string
  const item = uuid()
  await asSystem()
  await db.query(
    `insert into ${schema}.item_definitions(id,campaign_id,name,category,origin,created_by) values ($1,$2,'Frost Dagger','weapon','dm',$3)`,
    [item, c, dm],
  )
  /** A file the Worker stored, as media_record and media_settle leave it. */
  const stored = async (bucket: string, entity: string) => {
    const path = `${schema}/${c}/${entity}/${uuid()}.webp`
    await asSystem()
    await db.query('insert into media.objects(bucket_id,name,owner) values ($1,$2,$3)', [
      bucket,
      path,
      dm,
    ])
    return path
  }
  const target = async (kind: string, id: string) => {
    await asServer(dm)
    return scalar<Json>(`select ${schema}.mcp_picture_target($1,$2,$3) result`, [kind, c, id])
  }
  const queue = async (tool: string, toolset: string, kind: string, call: Json) => {
    await asServer(dm)
    const begun = await scalar<Json>(`select ${schema}.mcp_begin($1,$2,$3,true,null) result`, [
      tool,
      toolset,
      c,
    ])
    expect(begun.status).toBe('ok')
    return scalar<Json>(`select ${schema}.mcp_queue($1,$2,$3,$4) result`, [
      begun.action,
      kind,
      { title: 'A picture', lines: [], visible_to_players: true },
      call,
    ])
  }
  return { dm, player, c, arin, template, item, stored, target, queue }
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
  await db.query(
    "insert into media.worker_keys(hash) values (encode(sha256(convert_to($1, 'UTF8')), 'hex'))",
    [workerKey],
  )
  await db.query('insert into mcp.server_keys(hash) values ($1)', [
    createHash('sha256').update(serverKey).digest('hex'),
  ])
}, 180000)
afterAll(() => db.close())

describe.each(schemas)('%s: pictures through the MCP server', (schema) => {
  it("tells the DM's AI whether Players see a creature or an item, and nobody else", async () => {
    const t = await table(schema)
    expect(await t.target('item', t.item)).toMatchObject({
      kind: 'item',
      name: 'Frost Dagger',
      path: null,
      revision: expect.any(Number),
      visible: false,
    })
    expect(await t.target('template', t.template)).toMatchObject({ name: 'Tatre', visible: false })
    expect(await t.target('srd', 'goblin')).toMatchObject({ path: null, visible: false })
    // Once a character carries the item, Players see it.
    await asSystem()
    await db.query(
      `insert into ${schema}.inventory_items(campaign_id,character_id,definition_id,quantity,source) values ($1,$2,$3,1,'dm')`,
      [t.c, t.arin, t.item],
    )
    expect((await t.target('item', t.item)).visible).toBe(true)
    for (const who of [t.player]) {
      await asUser(who)
      for (const [kind, id] of [
        ['template', t.template],
        ['srd', 'goblin'],
      ])
        await expect(
          db.query(`select ${schema}.mcp_picture_target($1,$2,$3)`, [kind, t.c, id]),
        ).rejects.toThrow(/Forbidden/)
    }
    for (const [kind, id] of [
      ['item', 'not-a-uuid'],
      ['srd', 'Bad Id'],
      ['shop', t.item],
    ])
      await expect(t.target(kind!, id!)).rejects.toThrow(/Invalid request/)
    await expect(t.target('item', randomUUID())).rejects.toThrow(/Unavailable/)
    const outsider = await user('outsider')
    const otherDm = await user('other-dm')
    await asUser(otherDm)
    await db.query(`select ${schema}.create_campaign('Elsewhere')`)
    for (const who of [t.player, outsider, otherDm]) {
      await asUser(who)
      await expect(
        db.query(`select ${schema}.mcp_picture_target('item',$1,$2)`, [t.c, t.item]),
      ).rejects.toThrow(/Forbidden/)
    }
    await asSystem()
    await db.exec('set role anon')
    await expect(
      db.query(`select ${schema}.mcp_picture_target('item',$1,$2)`, [t.c, t.item]),
    ).rejects.toThrow(/permission denied/)
  })

  it('queues a picture with its path checked, previews both pictures and sets it on approval', async () => {
    const t = await table(schema)
    const path = await t.stored('item-images', t.item)
    const revision = (await t.target('item', t.item)).revision
    // A path outside the item's folder never queues.
    const foreign = `${schema}/${t.c}/${randomUUID()}/${randomUUID()}.webp`
    await expect(
      t.queue('set_item_picture', 'items', 'item_picture', {
        definition: t.item,
        expected_revision: revision,
        path: foreign,
      }),
    ).rejects.toThrow(/Invalid request/)
    // Nor under another tool or toolset.
    await expect(
      t.queue('set_creature_picture', 'bestiary', 'item_picture', {
        definition: t.item,
        expected_revision: revision,
        path,
      }),
    ).rejects.toThrow(/Invalid request/)
    const queued = await t.queue('set_item_picture', 'items', 'item_picture', {
      definition: t.item,
      expected_revision: revision,
      path,
    })
    expect(queued.status).toBe('pending')
    await asUser(t.dm)
    const [pending] = await scalar<Json[]>(`select ${schema}.mcp_my_pending($1) result`, [t.c])
    expect((pending!.preview as Json).fields).toEqual([
      { label: 'Item', value: 'Frost Dagger' },
      { label: 'Current picture', value: '' },
      { label: 'New picture', value: `item-images/${path}` },
    ])
    const decided = await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id])
    expect(decided).toMatchObject({ status: 'approved' })
    await asSystem()
    expect(
      await scalar(`select image_path result from ${schema}.item_definitions where id = $1`, [
        t.item,
      ]),
    ).toBe(path)
  })

  it('sets a creature picture on approval through the template RPC', async () => {
    const t = await table(schema)
    const path = await t.stored('creature-images', t.template)
    const { revision } = await t.target('template', t.template)
    const queued = await t.queue('set_creature_picture', 'bestiary', 'creature_picture', {
      template: t.template,
      expected_revision: revision,
      path,
    })
    await asUser(t.dm)
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id]),
    ).toMatchObject({ status: 'approved' })
    await asSystem()
    expect(
      await scalar(`select image_path result from ${schema}.combatant_templates where id = $1`, [
        t.template,
      ]),
    ).toBe(path)
  })

  it('purges the file of a rejected picture an hour later, and never a used one', async () => {
    const t = await table(schema)
    const rejected = await t.stored('item-images', t.item)
    const kept = await t.stored('item-images', t.item)
    const { revision } = await t.target('item', t.item)
    const one = await t.queue('set_item_picture', 'items', 'item_picture', {
      definition: t.item,
      expected_revision: revision,
      path: rejected,
    })
    const two = await t.queue('set_item_picture', 'items', 'item_picture', {
      definition: t.item,
      expected_revision: revision,
      path: kept,
    })
    await asUser(t.dm)
    await db.query(`select ${schema}.mcp_decide($1,false)`, [one.id])
    await db.query(`select ${schema}.mcp_decide($1,false)`, [two.id])
    // The second file got attached in the app meanwhile: it stays.
    await asSystem()
    await db.query(`update ${schema}.item_definitions set image_path = $2 where id = $1`, [
      t.item,
      kept,
    ])
    const purge = async () => {
      await db.exec('reset role; set role anon')
      await db.query("select set_config('request.headers', $1, false)", [
        JSON.stringify({ 'x-media-worker': workerKey }),
      ])
      const result = await scalar<Json[]>('select public.media_expired(100) result')
      await asSystem()
      return result.filter((r) => r.bucket === 'item-images')
    }
    // Within the hour nothing goes.
    expect(await purge()).toEqual([])
    await db.query(
      `update ${priv(schema)}.mcp_pending set decided_at = now() - interval '2 hours' where id in ($1, $2)`,
      [one.id, two.id],
    )
    expect(await purge()).toEqual([{ bucket: 'item-images', name: rejected }])
    expect(
      (await db.query('select name from media.objects where name in ($1,$2)', [rejected, kept]))
        .rows,
    ).toEqual([{ name: kept }])
    // A change whose path names another campaign's folder, or a file someone else uploaded, never
    // reaches the purge, even rejected and old.
    const elsewhere = `${schema}/${randomUUID()}/${t.item}/${randomUUID()}.webp`
    const someoneElse = `${schema}/${t.c}/${t.item}/${randomUUID()}.webp`
    await db.query('insert into media.objects(bucket_id,name,owner) values ($1,$2,$3),($1,$4,$5)', [
      'item-images',
      elsewhere,
      t.dm,
      someoneElse,
      t.player,
    ])
    const forged = []
    for (const path of [elsewhere, someoneElse])
      forged.push(
        (
          await t.queue('set_item_picture', 'items', 'item_picture', {
            definition: t.item,
            expected_revision: revision,
            path,
          })
        ).id,
      )
    await asUser(t.dm)
    for (const pending of forged) await db.query(`select ${schema}.mcp_decide($1,false)`, [pending])
    await asSystem()
    await db.query(
      `update ${priv(schema)}.mcp_pending set decided_at = now() - interval '2 hours' where id = any($1)`,
      [forged],
    )
    expect(await purge()).toEqual([])
    expect(
      (
        await db.query('select name from media.objects where name in ($1,$2)', [
          elsewhere,
          someoneElse,
        ])
      ).rows,
    ).toHaveLength(2)
    // Without the Worker's key the purge refuses.
    await db.exec('reset role; set role anon')
    await db.query("select set_config('request.headers', '{}', false)")
    await expect(db.query('select public.media_expired(100)')).rejects.toThrow(/Forbidden/)
  })
})
