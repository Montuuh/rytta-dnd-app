import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-209: the Treasury fixes. One batch RPC applies listing, shop, item and modifier fixes with
// the revisions the DM saw, all or nothing, and returns the inverse actions for Undo.

const migration = '20270107120000_economy_fix.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type Fix = { applied: (Json & { before: Json; after: Json })[]; undo: Json[] }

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
const json = (value: unknown) => JSON.stringify(value)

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
async function campaign(dm: string, name: string) {
  await asUser(dm)
  return scalar<string>('select public.create_campaign($1) result', [name])
}
async function character(c: string, dm: string, name: string) {
  await asUser(dm)
  return scalar<string>('select public.create_character($1, $2) result', [c, name])
}
async function assign(c: string, dm: string, ch: string, who: string) {
  await asUser(dm)
  const invitation = await scalar<string>(
    'select public.invite_character_player($1, $2, $3) result',
    [c, ch, emails.get(who)],
  )
  await asUser(who)
  await db.query('select public.respond_campaign_invitation($1, true)', [invitation])
}
const definition = async (c: string, item: Json) =>
  (
    await scalar<{ id: string }>('select public.save_item_definition($1,null,null,$2,$3) result', [
      c,
      json({ weight_tenths: 10, category: 'gear', ...item }),
      randomUUID(),
    ])
  ).id
const shop = (c: string, item: Json) =>
  scalar<string>('select public.save_shop($1,null,null,$2,$3) result', [
    c,
    json({ visibility: 'party', mode: 'auto', resale_percent: 50, ...item }),
    randomUUID(),
  ])
const listing = (c: string, s: string, item: Json) =>
  scalar<string>('select public.save_listing($1,$2,null,null,$3,$4) result', [
    c,
    s,
    json(item),
    randomUUID(),
  ])
const fix = (c: string, actions: unknown, key = randomUUID()) =>
  scalar<Fix>('select public.apply_economy_fix($1, $2, $3) result', [c, key, json(actions)])

let dm: string, player: string, dmB: string, outsider: string, admin: string
let c: string, cB: string, arin: string, bea: string, foreignChar: string
let potion: string, sword: string, foreignItem: string
let market: string, guild: string, foreignShop: string
let potionAt: string, swordAt: string, foreignListing: string

const row = (sql: string, args: unknown[]) =>
  scalar<Json & { revision: number }>(`select to_jsonb(x) result from (${sql}) x`, args)
const listingRow = (id: string) =>
  row(
    'select price::float8 price, stock, revision::int revision from public.shop_listings where id = $1',
    [id],
  )
const shopRow = (id: string) =>
  row('select resale_percent, mode, revision::int revision from public.shops where id = $1', [id])
const itemRow = (id: string) =>
  row(
    'select value_gp::float8 value_gp, rarity, revision::int revision from public.item_definitions where id = $1',
    [id],
  )
const modifierOf = async (s: string, ch: string) => {
  await asSystem()
  return scalar<number>(
    `select coalesce((select percent from public.shop_modifiers
        where shop_id = $1 and character_id = $2), 0) result`,
    [s, ch],
  )
}
async function state() {
  await asSystem()
  return {
    potionAt: await listingRow(potionAt),
    swordAt: await listingRow(swordAt),
    market: await shopRow(market),
    guild: await shopRow(guild),
    potion: await itemRow(potion),
    sword: await itemRow(sword),
    modifier: await modifierOf(market, arin),
  }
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
  await db.exec(relaxQuotasSql)

  dm = await user('dm')
  player = await user('player')
  dmB = await user('dmb')
  outsider = await user('outsider')
  admin = await user('admin')
  c = await campaign(dm, 'Market town')
  cB = await campaign(dmB, 'Winter Keep')
  arin = await character(c, dm, 'Arin')
  bea = await character(c, dm, 'Bea')
  foreignChar = await character(cB, dmB, 'Foreigner')
  await assign(c, dm, arin, player)
  await asSystem()
  await db.query('insert into private.super_admins(user_id) values ($1)', [admin])

  await asUser(dm)
  potion = await definition(c, { name: 'Healing potion', category: 'consumable', value_gp: 50 })
  sword = await definition(c, { name: 'Longsword', category: 'weapon', value_gp: 15 })
  market = await shop(c, { name: 'Market', resale_percent: 60 })
  guild = await shop(c, { name: 'Guild', mode: 'approval', resale_percent: 0 })
  potionAt = await listing(c, market, { definition_id: potion, price: 50, stock: 5 })
  swordAt = await listing(c, market, { definition_id: sword, price: 15 })
  await db.query('select public.set_shop_modifier($1,$2,$3,-20)', [c, market, arin])
  await asUser(dmB)
  foreignItem = await definition(cB, { name: 'Ice blade', category: 'weapon', value_gp: 100 })
  foreignShop = await shop(cB, { name: 'Frost market' })
  foreignListing = await listing(cB, foreignShop, { definition_id: foreignItem, price: 100 })
}, 180000)
afterAll(() => db.close())

describe('RYT-209 apply_economy_fix', () => {
  it('applies a batch atomically with before, after and the inverse actions', async () => {
    const s0 = await state()
    await asUser(dm)
    const key = randomUUID()
    const actions = [
      {
        kind: 'listing',
        listing_id: potionAt,
        revision: s0.potionAt.revision,
        price: 75.5,
        stock: null,
      },
      {
        kind: 'shop',
        shop_id: market,
        revision: s0.market.revision,
        resale_percent: 40,
        mode: 'approval',
      },
      {
        kind: 'item',
        definition_id: sword,
        revision: s0.sword.revision,
        value_gp: null,
        rarity: 'rare',
      },
      { kind: 'modifier', shop_id: market, character_id: arin, expected_percent: -20, percent: 10 },
      { kind: 'modifier', shop_id: guild, character_id: bea, expected_percent: 0, percent: -5 },
    ]
    const result = await fix(c, actions, key)
    expect(result.applied).toEqual([
      {
        kind: 'listing',
        id: potionAt,
        before: { price: 50, stock: 5, revision: s0.potionAt.revision },
        after: { price: 75.5, stock: null, revision: s0.potionAt.revision + 1 },
      },
      {
        kind: 'shop',
        id: market,
        before: { resale_percent: 60, mode: 'auto', revision: s0.market.revision },
        after: { resale_percent: 40, mode: 'approval', revision: s0.market.revision + 1 },
      },
      {
        kind: 'item',
        id: sword,
        before: { value_gp: 15, rarity: 'common', revision: s0.sword.revision },
        after: { value_gp: null, rarity: 'rare', revision: s0.sword.revision + 1 },
      },
      {
        kind: 'modifier',
        id: market,
        character_id: arin,
        before: { percent: -20 },
        after: { percent: 10 },
      },
      {
        kind: 'modifier',
        id: guild,
        character_id: bea,
        before: { percent: 0 },
        after: { percent: -5 },
      },
    ])
    expect(result.undo).toEqual([
      {
        kind: 'listing',
        listing_id: potionAt,
        revision: s0.potionAt.revision + 1,
        price: 50,
        stock: 5,
      },
      {
        kind: 'shop',
        shop_id: market,
        revision: s0.market.revision + 1,
        resale_percent: 60,
        mode: 'auto',
      },
      {
        kind: 'item',
        definition_id: sword,
        revision: s0.sword.revision + 1,
        value_gp: 15,
        rarity: 'common',
      },
      { kind: 'modifier', shop_id: market, character_id: arin, expected_percent: 10, percent: -20 },
      { kind: 'modifier', shop_id: guild, character_id: bea, expected_percent: -5, percent: 0 },
    ])
    const s1 = await state()
    expect(s1).toEqual({
      ...s0,
      potionAt: { price: 75.5, stock: null, revision: s0.potionAt.revision + 1 },
      market: { resale_percent: 40, mode: 'approval', revision: s0.market.revision + 1 },
      sword: { value_gp: null, rarity: 'rare', revision: s0.sword.revision + 1 },
      modifier: 10,
    })
    // Untouched rows keep their revision; the other fields of a touched row stay.
    expect(s1.swordAt).toEqual(s0.swordAt)
    expect(s1.guild).toEqual(s0.guild)
    expect(await modifierOf(guild, bea)).toBe(-5)

    // Replay returns the stored result and changes nothing; another payload is refused.
    await asUser(dm)
    expect(await fix(c, actions, key)).toEqual(result)
    expect(await state()).toEqual(s1)
    await asUser(dm)
    await expect(fix(c, actions.slice(0, 1), key)).rejects.toThrow(/Request mismatch/)

    // Undo restores everything, as one more batch with a new request id.
    await asUser(dm)
    const undone = await fix(c, result.undo)
    const s2 = await state()
    expect(s2).toEqual({
      ...s0,
      potionAt: { ...s0.potionAt, revision: s0.potionAt.revision + 2 },
      market: { ...s0.market, revision: s0.market.revision + 2 },
      sword: { ...s0.sword, revision: s0.sword.revision + 2 },
    })
    expect(await modifierOf(guild, bea)).toBe(0)
    // Undoing the undo applies the fix again.
    expect(undone.undo[0]).toEqual({
      kind: 'listing',
      listing_id: potionAt,
      revision: s0.potionAt.revision + 2,
      price: 75.5,
      stock: null,
    })
  })

  it('changes nothing when one of three actions is stale', async () => {
    const s0 = await state()
    await asUser(dm)
    for (const stale of [
      { kind: 'item', definition_id: potion, revision: s0.potion.revision + 1, value_gp: 1 },
      { kind: 'modifier', shop_id: market, character_id: arin, expected_percent: 33, percent: 1 },
    ])
      await expect(
        fix(c, [
          { kind: 'listing', listing_id: swordAt, revision: s0.swordAt.revision, price: 99 },
          { kind: 'shop', shop_id: guild, revision: s0.guild.revision, resale_percent: 10 },
          stale,
        ]),
      ).rejects.toThrow(/Stale revision/)
    expect(await state()).toEqual(s0)
  })

  it('refuses an undo after a later save_listing changed the row', async () => {
    const s0 = await state()
    await asUser(dm)
    const result = await fix(c, [
      { kind: 'listing', listing_id: swordAt, revision: s0.swordAt.revision, price: 20 },
    ])
    await db.query('select public.save_listing($1,$2,$3,$4,$5,$6)', [
      c,
      market,
      swordAt,
      s0.swordAt.revision + 1,
      json({ price: 22 }),
      randomUUID(),
    ])
    await expect(fix(c, result.undo)).rejects.toThrow(/Stale revision/)
    expect((await state()).swordAt).toMatchObject({ price: 22, revision: s0.swordAt.revision + 2 })
  })

  it('validates shapes, limits and values before writing', async () => {
    const s0 = await state()
    await asUser(dm)
    const ok = { kind: 'listing', listing_id: swordAt, revision: s0.swordAt.revision }
    const many = Array.from({ length: 51 }, () => ({ ...ok, price: 1 }))
    for (const actions of [
      [],
      many,
      {},
      null,
      [5],
      [{ ...ok, price: 1, extra: true }],
      [ok],
      [{ ...ok, price: 100000001 }],
      [{ ...ok, price: -1 }],
      [{ ...ok, price: 1.001 }],
      [{ ...ok, price: null }],
      [{ ...ok, stock: 10000 }],
      [{ ...ok, stock: 1.5 }],
      [{ ...ok, stock: '3' }],
      [{ ...ok, revision: '1', price: 1 }],
      [{ ...ok, revision: -1, price: 1 }],
      [{ ...ok, listing_id: 'nope', price: 1 }],
      [
        { ...ok, price: 1 },
        { ...ok, price: 2 },
      ],
      [{ kind: 'shop', shop_id: guild, revision: s0.guild.revision, resale_percent: 101 }],
      [{ kind: 'shop', shop_id: guild, revision: s0.guild.revision, resale_percent: -1 }],
      [{ kind: 'shop', shop_id: guild, revision: s0.guild.revision, mode: 'free' }],
      [{ kind: 'item', definition_id: potion, revision: s0.potion.revision, rarity: 'mythic' }],
      [{ kind: 'item', definition_id: potion, revision: s0.potion.revision, value_gp: 'x' }],
      [
        {
          kind: 'modifier',
          shop_id: market,
          character_id: arin,
          expected_percent: -20,
          percent: 101,
        },
      ],
      [{ kind: 'modifier', shop_id: market, character_id: arin, percent: 5 }],
      [
        {
          kind: 'modifier',
          shop_id: market,
          character_id: arin,
          expected_percent: -20,
          percent: 5,
        },
        {
          kind: 'modifier',
          shop_id: market,
          character_id: arin,
          expected_percent: -20,
          percent: 6,
        },
      ],
      [{ kind: 'merge', from: potion, into: sword }],
      [{ ...ok, price: 1, note: 'x'.repeat(33000) }],
    ])
      await expect(fix(c, actions)).rejects.toThrow(/Invalid request/)
    await expect(
      scalar('select public.apply_economy_fix($1, null, $2) result', [
        c,
        json([{ ...ok, price: 1 }]),
      ]),
    ).rejects.toThrow(/Invalid request/)
    expect(await state()).toEqual(s0)
  })

  it('refuses rows of another campaign and archived rows as unavailable', async () => {
    const s0 = await state()
    await asSystem()
    const foreignRevision = await scalar<number>(
      'select revision::int result from public.shop_listings where id = $1',
      [foreignListing],
    )
    await asUser(dm)
    for (const [action, message] of [
      [
        { kind: 'listing', listing_id: foreignListing, revision: foreignRevision, price: 1 },
        /Listing unavailable/,
      ],
      [{ kind: 'shop', shop_id: foreignShop, revision: 0, resale_percent: 5 }, /Shop unavailable/],
      [{ kind: 'item', definition_id: foreignItem, revision: 0, value_gp: 1 }, /Item unavailable/],
      [{ kind: 'item', definition_id: randomUUID(), revision: 0, value_gp: 1 }, /Item unavailable/],
      [
        {
          kind: 'modifier',
          shop_id: foreignShop,
          character_id: arin,
          expected_percent: 0,
          percent: 5,
        },
        /Shop unavailable/,
      ],
      [
        {
          kind: 'modifier',
          shop_id: market,
          character_id: foreignChar,
          expected_percent: 0,
          percent: 5,
        },
        /Character unavailable/,
      ],
    ] as const)
      await expect(
        fix(c, [
          { kind: 'shop', shop_id: guild, revision: s0.guild.revision, mode: 'auto' },
          action,
        ]),
      ).rejects.toThrow(message)
    const archived = await shop(c, { name: 'Closed' })
    await db.query('select public.archive_shop($1, $2)', [c, archived])
    await expect(
      fix(c, [{ kind: 'shop', shop_id: archived, revision: 0, mode: 'approval' }]),
    ).rejects.toThrow(/Shop unavailable/)
    expect(await state()).toEqual(s0)
    await asSystem()
    expect(
      await scalar<number>('select revision::int result from public.shop_listings where id = $1', [
        foreignListing,
      ]),
    ).toBe(foreignRevision)
  })

  it('lets a super admin fix while admin access is open', async () => {
    const s0 = await state()
    await asUser(admin)
    const action = { kind: 'shop', shop_id: guild, revision: s0.guild.revision, resale_percent: 5 }
    await expect(fix(c, [action])).rejects.toThrow(/Forbidden/)
    await db.query('select public.admin_enter_campaign($1)', [c])
    const result = await fix(c, [action])
    expect(result.applied[0]).toMatchObject({ after: { resale_percent: 5 } })
    await fix(c, result.undo)
    await db.query('select public.admin_exit_campaign($1)', [c])
    await expect(fix(c, result.undo)).rejects.toThrow(/Forbidden/)
  })

  it('refuses anon, an outsider, a Player and a DM of another campaign, with own and foreign ids', async () => {
    const s0 = await state()
    const own = [
      { kind: 'listing', listing_id: potionAt, revision: s0.potionAt.revision, price: 1 },
    ]
    const foreign = [{ kind: 'listing', listing_id: foreignListing, revision: 0, price: 1 }]
    await asAnon()
    await expect(fix(c, own)).rejects.toThrow(/permission denied/)
    for (const who of [outsider, player, dmB]) {
      await asUser(who)
      const calls: [string, unknown][] = [
        [c, own],
        [c, foreign],
      ]
      if (who !== dmB) calls.push([cB, own], [cB, foreign])
      for (const [target, actions] of calls)
        await expect(fix(target, actions)).rejects.toThrow(/Forbidden/)
    }
    // A DM of another campaign uses an own request id on this campaign: still Forbidden.
    expect(await state()).toEqual(s0)
    // The other DM fixing their own campaign cannot reach this campaign's rows.
    await asUser(dmB)
    await expect(fix(cB, own)).rejects.toThrow(/Listing unavailable/)
    expect(await state()).toEqual(s0)
  })

  it('is a security definer with a fixed search path, in production and PRE, and adds no table', async () => {
    await asSystem()
    const rows = (
      await db.query<{ fn: string; definer: boolean; config: string[] }>(
        `select p.oid::regprocedure::text fn, p.prosecdef definer, p.proconfig config from pg_proc p
          where p.proname = 'apply_economy_fix' order by 1`,
      )
    ).rows
    expect(rows.map((r) => r.fn)).toEqual(
      ['pre.apply_economy_fix(uuid,uuid,jsonb)', 'apply_economy_fix(uuid,uuid,jsonb)'].sort(),
    )
    for (const r of rows) expect(r).toMatchObject({ definer: true, config: ['search_path=""'] })
    expect(
      await scalar<boolean>(
        "select has_function_privilege('anon', 'public.apply_economy_fix(uuid,uuid,jsonb)', 'execute') result",
      ),
    ).toBe(false)
    // The PRE copy writes PRE rows only.
    const body = await scalar<string>(
      "select pg_get_functiondef('pre.apply_economy_fix(uuid,uuid,jsonb)'::regprocedure) result",
    )
    expect(body).not.toMatch(/\bpublic\.|\bprivate\./)
    expect(body).toMatch(/pre_private\.campaign_requests/)
    expect(
      await scalar<number>(
        `select count(*)::int result from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind = 'r' and n.nspname in ('public', 'private')`,
      ),
    ).toBe(
      await scalar<number>(
        `select count(*)::int result from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind = 'r' and n.nspname in ('pre', 'pre_private')`,
      ),
    )
  })
})
