import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-211: the gold journal. Every change of a purse writes one journal row in the same
// transaction; history is reconstructed once; the DM awards, charges and undoes gold and keeps
// reward promises. Players, outsiders and other DMs read and write nothing of it.

const migration = '20270108120000_gold_journal.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type Movement = {
  kind: string
  delta: number
  balance_after: number
  reconstructed: boolean
  reason: string | null
  order: boolean
  trade: boolean
}
type Batch = {
  group_id: string
  kind: string
  reason: string
  movements: { id: string; character_id: string; delta: number; balance_after: number }[]
  promise: (Json & { status: string; revision: number }) | null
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

let dm: string, player: string, peer: string, dmB: string, outsider: string, coDm: string
let c: string, cB: string, arin: string, bea: string, cato: string, foreignChar: string
let potion: string, market: string, guild: string, potionAt: string, guildPotion: string
let quest: string, foreignQuest: string, levelThree: string

// Schema-parametrised calls, so PRE is exercised with the same helpers.
const rpc = {
  award: (s: string, camp: string, payload: unknown, key = randomUUID()) =>
    scalar<Batch>(`select ${s}.award_gold($1, $2, $3) result`, [camp, json(payload), key]),
  charge: (s: string, camp: string, payload: unknown, key = randomUUID()) =>
    scalar<Batch>(`select ${s}.charge_gold($1, $2, $3) result`, [camp, json(payload), key]),
  undo: (s: string, camp: string, group: string | null, key = randomUUID()) =>
    scalar<Batch>(`select ${s}.undo_gold($1, $2, $3) result`, [camp, group, key]),
  list: (
    s: string,
    camp: string,
    ch: string | null = null,
    before: string | null = null,
    max = 50,
  ) =>
    scalar<{
      movements: (Json & { kind: string; created_at: string })[]
      next_before: string | null
    }>(`select ${s}.list_gold_movements($1, $2, $3, $4) result`, [camp, ch, before, max]),
  savePromise: (
    s: string,
    camp: string,
    id: string,
    revision: number,
    payload: unknown,
    key = randomUUID(),
  ) =>
    scalar<Json & { status: string; revision: number }>(
      `select ${s}.save_reward_promise($1, $2, $3, $4, $5) result`,
      [camp, id, revision, json(payload), key],
    ),
  promiseStatus: (
    s: string,
    camp: string,
    id: string,
    revision: number,
    status: string,
    key = randomUUID(),
  ) =>
    scalar<Json & { status: string; revision: number }>(
      `select ${s}.set_reward_promise_status($1, $2, $3, $4, $5) result`,
      [camp, id, revision, status, key],
    ),
  promises: (s: string, camp: string, q: string | null = null) =>
    scalar<(Json & { id: string; status: string })[]>(
      `select ${s}.list_reward_promises($1, $2) result`,
      [camp, q],
    ),
  loot: (
    s: string,
    camp: string,
    allocations: unknown,
    gold: unknown,
    key = randomUUID(),
    name: string | null = null,
  ) =>
    scalar<Json & { gold?: { movements: Json[] } }>(
      `select ${s}.distribute_loot($1, $2, $3, $4, $5) result`,
      [camp, json(allocations), name, key, gold === null ? null : json(gold)],
    ),
}

const gold = async (ch: string, s = 'public') => {
  await asSystem()
  return scalar<number>(
    `select gold::float8 result from ${s}.character_resources where character_id = $1`,
    [ch],
  )
}
const revision = async (ch: string, s = 'public') => {
  await asSystem()
  return scalar<number>(
    `select revision::int result from ${s}.character_resources where character_id = $1`,
    [ch],
  )
}
const journal = async (ch: string, s = 'public') => {
  await asSystem()
  return (
    await db.query<Movement>(
      `select kind, delta::float8 delta, balance_after::float8 balance_after, reconstructed, reason,
          order_id is not null "order", trade_id is not null trade
         from ${s}.gold_movements where character_id = $1 order by resource_revision`,
      [ch],
    )
  ).rows
}
const liveCount = async (s = 'public') => {
  await asSystem()
  return scalar<number>(
    `select count(*)::int result from ${s}.gold_movements where not reconstructed`,
  )
}
// Every purse equals the balance of its last journal row.
const consistent = async (s = 'public') => {
  await asSystem()
  return scalar<number>(
    `select count(*)::int result from ${s}.character_resources r
      where r.gold <> coalesce((select g.balance_after from ${s}.gold_movements g
        where g.character_id = r.character_id order by g.resource_revision desc limit 1), 0)`,
  )
}
const setResources = async (ch: string, value: number, reason?: string | null) => {
  const rev = await revision(ch)
  await asUser(dm)
  const args = [c, ch, rev, value, randomUUID()]
  if (reason === undefined)
    return db.query('select public.set_character_resources($1,$2,$3,$4,0,0,0,$5)', args)
  return db.query('select public.set_character_resources($1,$2,$3,$4,0,0,0,$5,$6)', [
    ...args,
    reason,
  ])
}
const buy = async (s: string, ch: string, listing: string, quantity = 1) => {
  await asUser(player)
  return scalar<{ order_id: string; status: string }>(
    'select public.checkout($1,$2,$3,$4,$5,$6) result',
    [c, s, ch, json([{ listing_id: listing, quantity }]), '', randomUUID()],
  )
}
const sell = async (ch: string) => {
  await asUser(player)
  await db.query('select public.sell_to_shop($1,$2,$3,$4,$5,$6)', [
    c,
    market,
    ch,
    json([{ definition_id: potion, quantity: 1 }]),
    '',
    randomUUID(),
  ])
}
const revert = async (order: string) => {
  await asUser(dm)
  await db.query('select public.revert_order($1,$2,$3,$4)', [c, order, '', randomUUID()])
}
async function trade(amount: number) {
  await asUser(player)
  const t = await scalar<{ trade_id: string }>('select public.invite_trade($1,$2,$3,$4) result', [
    c,
    arin,
    bea,
    randomUUID(),
  ])
  await asUser(peer)
  await db.query('select public.respond_trade_invite($1,$2,true,$3)', [c, t.trade_id, randomUUID()])
  const rev = async () => {
    await asSystem()
    return scalar<number>('select revision::int result from public.trades where id = $1', [
      t.trade_id,
    ])
  }
  let r = await rev()
  await asUser(player)
  await db.query('select public.set_trade_offer($1,$2,$3,$4,$5,$6,$7)', [
    c,
    t.trade_id,
    arin,
    r,
    '[]',
    amount,
    randomUUID(),
  ])
  r = await rev()
  await asUser(peer)
  await db.query('select public.confirm_trade($1,$2,$3,$4,$5)', [
    c,
    t.trade_id,
    bea,
    r,
    randomUUID(),
  ])
  await asUser(player)
  await db.query('select public.confirm_trade($1,$2,$3,$4,$5)', [
    c,
    t.trade_id,
    arin,
    r,
    randomUUID(),
  ])
}
const partyLevel = async (level: number) => {
  await asUser(dm)
  await db.query('select public.set_party_level($1, $2, $3)', [c, level, randomUUID()])
  await asSystem()
  return scalar<string>(
    `select created_at::text result from public.campaign_events
      where campaign_id = $1 and kind = 'party_level' order by created_at desc limit 1`,
    [c],
  )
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
  await db.exec(relaxQuotasSql)

  dm = await user('dm')
  player = await user('player')
  peer = await user('peer')
  dmB = await user('dmb')
  outsider = await user('outsider')
  coDm = await user('codm')
  await asUser(dm)
  c = await scalar<string>("select public.create_campaign('Gold town') result")
  arin = await scalar<string>("select public.create_character($1, 'Arin') result", [c])
  bea = await scalar<string>("select public.create_character($1, 'Bea') result", [c])
  cato = await scalar<string>("select public.create_character($1, 'Cato') result", [c])
  for (const [ch, who] of [
    [arin, player],
    [bea, peer],
  ] as const) {
    await asUser(dm)
    const invitation = await scalar<string>(
      'select public.invite_character_player($1, $2, $3) result',
      [c, ch, emails.get(who)],
    )
    await asUser(who)
    await db.query('select public.respond_campaign_invitation($1, true)', [invitation])
  }
  await asUser(dmB)
  cB = await scalar<string>("select public.create_campaign('Winter Keep') result")
  foreignChar = await scalar<string>("select public.create_character($1, 'Foreigner') result", [cB])
  await asSystem()
  await db.query(
    "insert into public.campaign_members(campaign_id, user_id, role) values ($1, $2, 'dm')",
    [c, coDm],
  )
  quest = randomUUID()
  foreignQuest = randomUUID()
  await db.query(
    "insert into public.quests(id, campaign_id, title, status) values ($1, $2, 'Bounty', 'active')",
    [quest, c],
  )
  await db.query(
    "insert into public.quests(id, campaign_id, title, status) values ($1, $2, 'Other', 'active')",
    [foreignQuest, cB],
  )

  // History before the journal: purses set out of band (no audit event), then the usual paths.
  await partyLevel(2)
  await asSystem()
  await db.exec('set session_replication_role = replica')
  await db.query('update public.character_resources set gold = 30 where character_id = $1', [arin])
  await db.query('update public.character_resources set gold = 15 where character_id = $1', [cato])
  await db.exec('set session_replication_role = origin')
  await setResources(arin, 200)
  await setResources(bea, 40)
  await asUser(dm)
  potion = (
    await scalar<{ id: string }>('select public.save_item_definition($1,null,null,$2,$3) result', [
      c,
      json({ name: 'Potion', category: 'consumable', value_gp: 10, weight_tenths: 1 }),
      randomUUID(),
    ])
  ).id
  market = await scalar<string>('select public.save_shop($1,null,null,$2,$3) result', [
    c,
    json({ name: 'Market', visibility: 'party', mode: 'auto', resale_percent: 50 }),
    randomUUID(),
  ])
  guild = await scalar<string>('select public.save_shop($1,null,null,$2,$3) result', [
    c,
    json({ name: 'Guild', visibility: 'party', mode: 'approval', resale_percent: 0 }),
    randomUUID(),
  ])
  potionAt = await scalar<string>('select public.save_listing($1,$2,null,null,$3,$4) result', [
    c,
    market,
    json({ definition_id: potion, price: 10 }),
    randomUUID(),
  ])
  guildPotion = await scalar<string>('select public.save_listing($1,$2,null,null,$3,$4) result', [
    c,
    guild,
    json({ definition_id: potion, price: 20 }),
    randomUUID(),
  ])
  await buy(market, arin, potionAt, 2) // 180
  await sell(arin) // 185
  const reverted = await buy(market, arin, potionAt) // 175
  await revert(reverted.order_id) // 185
  await trade(10) // Arin 175, Bea 50
  await asUser(dm)
  await db.query('select public.save_session_continuity($1,0,null,false,$2,$3,$4,$5,$6)', [
    c,
    'note',
    'scene',
    '  A dragon egg  ',
    '',
    randomUUID(),
  ])

  // A PRE copied before this file receives the remapped DDL and its own reconstruction.
  await asSystem()
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of files.filter((f) => f >= migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
}, 240000)
afterAll(() => db.close())

const reconstructedArin = [
  { kind: 'opening', delta: 30, balance_after: 30, order: false, trade: false },
  { kind: 'manual', delta: 170, balance_after: 200, order: false, trade: false },
  { kind: 'purchase', delta: -20, balance_after: 180, order: true, trade: false },
  { kind: 'sale', delta: 5, balance_after: 185, order: true, trade: false },
  { kind: 'purchase', delta: -10, balance_after: 175, order: true, trade: false },
  { kind: 'revert', delta: 10, balance_after: 185, order: true, trade: false },
  { kind: 'trade', delta: -10, balance_after: 175, order: false, trade: true },
].map((m) => ({ ...m, reconstructed: true, reason: null }))

describe('RYT-211 reconstruction', () => {
  it('rebuilds past gold changes with openings and attribution, in production and PRE', async () => {
    for (const s of ['public', 'pre']) {
      expect(await journal(arin, s)).toEqual(reconstructedArin)
      expect(await journal(bea, s)).toEqual(
        [
          { kind: 'manual', delta: 40, balance_after: 40, order: false, trade: false },
          { kind: 'trade', delta: 10, balance_after: 50, order: false, trade: true },
        ].map((m) => ({ ...m, reconstructed: true, reason: null })),
      )
      expect(await journal(cato, s)).toEqual([
        {
          kind: 'opening',
          delta: 15,
          balance_after: 15,
          order: false,
          trade: false,
          reconstructed: true,
          reason: null,
        },
      ])
      expect(await consistent(s)).toBe(0)
      expect(await liveCount(s)).toBe(0)
    }
  })

  it('adds nothing when it runs again', async () => {
    await asSystem()
    const before = await scalar<number>(
      'select (select count(*) from public.gold_movements) + (select count(*) from pre.gold_movements) result',
    )
    await db.exec(readFileSync(`supabase/migrations/${migration}`, 'utf8'))
    // The rerun brings back its own list_gold_movements beside the one RYT-247 replaced it with
    // (a fifth argument), which makes calls ambiguous: that later migration runs again too.
    // So do the files of RYT-265, which replaced it once more (a sixth argument) and gave the purses
    // their way to the stash.
    for (const later of [
      '20270214120000_starting_kits.sql',
      '20270302120000_stash.sql',
      '20270302125000_stash_rpcs.sql',
      '20270302130000_stash_loot_and_sales.sql',
    ])
      await db.exec(readFileSync(`supabase/migrations/${later}`, 'utf8'))
    expect(
      await scalar<number>(
        'select (select count(*) from public.gold_movements) + (select count(*) from pre.gold_movements) result',
      ),
    ).toBe(before)
    expect(await journal(arin)).toEqual(reconstructedArin)
    expect(
      await scalar<number>(
        "select count(*)::int result from public.reward_promises where items_note = 'A dragon egg'",
      ),
    ).toBe(1)
  })

  it('turns the pending reward into an open promise in both environments, once', async () => {
    await asSystem()
    for (const s of ['public', 'pre'])
      expect(
        (
          await db.query(
            `select id::text, status, items_note, gold, created_by from ${s}.reward_promises where campaign_id = $1`,
            [c],
          )
        ).rows,
      ).toEqual([
        {
          id: await scalar<string>("select md5('pending_reward:' || $1)::uuid::text result", [c]),
          status: 'open',
          items_note: 'A dragon egg',
          gold: null,
          created_by: null,
        },
      ])
    await asUser(dm)
    const continuity = await scalar<{ pendingReward: string; promises: Json[] }>(
      'select public.get_session_continuity($1) result',
      [c],
    )
    expect(continuity.pendingReward).toBe('A dragon egg')
    expect(continuity.promises).toEqual([
      expect.objectContaining({ items_note: 'A dragon egg', status: 'open' }),
    ])
  })
})

describe('RYT-211 journal on every path', () => {
  beforeAll(async () => {
    levelThree = await partyLevel(3)
  })

  it('writes exactly one row per character per change, with the balance after', async () => {
    let count = await liveCount()
    const step = async (rows: number) => {
      const now = await liveCount()
      expect(now - count).toBe(rows)
      count = now
      expect(await consistent()).toBe(0)
    }
    const order = await buy(market, arin, potionAt) // auto: 165
    await step(1)
    const pending = await buy(guild, arin, guildPotion) // approval: nothing moves yet
    expect(pending.status).toBe('pending')
    await step(0)
    await asUser(dm)
    await db.query("select public.respond_order($1,$2,'approve',null,null,$3)", [
      c,
      pending.order_id,
      randomUUID(),
    ])
    await step(1) // 145
    await sell(arin) // 150
    await step(1)
    await revert(order.order_id) // 160
    await step(1)
    await trade(5) // Arin 155, Bea 55
    await step(2)
    await setResources(bea, 60, 'Found coins')
    await step(1)
    await setResources(bea, 60, 'Nothing moved') // no gold change, no row
    await step(0)
    await setResources(bea, 58)
    await step(1)
    await setResources(cato, 20, '')
    await step(1)
    expect((await journal(arin)).slice(reconstructedArin.length)).toEqual([
      {
        kind: 'purchase',
        delta: -10,
        balance_after: 165,
        reconstructed: false,
        reason: null,
        order: true,
        trade: false,
      },
      {
        kind: 'purchase',
        delta: -20,
        balance_after: 145,
        reconstructed: false,
        reason: null,
        order: true,
        trade: false,
      },
      {
        kind: 'sale',
        delta: 5,
        balance_after: 150,
        reconstructed: false,
        reason: null,
        order: true,
        trade: false,
      },
      {
        kind: 'revert',
        delta: 10,
        balance_after: 160,
        reconstructed: false,
        reason: null,
        order: true,
        trade: false,
      },
      {
        kind: 'trade',
        delta: -5,
        balance_after: 155,
        reconstructed: false,
        reason: null,
        order: false,
        trade: true,
      },
    ])
    expect((await journal(bea)).slice(2).map((m) => [m.kind, m.delta, m.reason])).toEqual([
      ['trade', 5, null],
      ['manual', 5, 'Found coins'],
      ['manual', -2, null],
    ])

    await asUser(dm)
    const award = await rpc.award('public', c, {
      split: 'even',
      total: 10,
      characters: [cato, bea, arin],
      reason: 'Goblin bounty',
      quest_id: quest,
    })
    await step(3)
    expect(award.movements.map((m) => [m.character_id, m.delta, m.balance_after])).toEqual([
      [arin, 3.34, 158.34],
      [bea, 3.33, 61.33],
      [cato, 3.33, 23.33],
    ])
    await asUser(dm)
    await rpc.charge('public', c, {
      lines: [{ character_id: arin, amount: 8.34 }],
      reason: 'Healer',
    })
    await step(1) // Arin 150
    await asUser(dm)
    const loot = await rpc.loot('public', c, [], {
      lines: [{ character_id: bea, amount: 6.67 }],
      reason: 'Chest',
    })
    await step(1) // Bea 68
    expect(loot).toEqual({
      allocations: [],
      batch_id: null,
      gold: {
        group_id: expect.any(String),
        reason: 'Chest',
        movements: [expect.objectContaining({ delta: 6.67 })],
      },
    })
    await asUser(dm)
    const escort = await rpc.award('public', c, {
      split: 'each',
      lines: [{ character_id: cato, amount: 7 }],
      reason: 'Escort',
    })
    await step(1) // Cato 30.33
    await asUser(dm)
    const undone = await rpc.undo('public', c, escort.group_id)
    await step(1) // Cato 23.33
    expect(undone).toMatchObject({ kind: 'undo', reverses_group: escort.group_id, promise: null })
    expect(undone.movements).toEqual([
      expect.objectContaining({ character_id: cato, delta: -7, balance_after: 23.33 }),
    ])
    expect([await gold(arin), await gold(bea), await gold(cato)]).toEqual([150, 68, 23.33])
    await asSystem()
    expect(
      await scalar<number>(
        "select count(*)::int result from public.gold_movements where kind = 'unattributed'",
      ),
    ).toBe(0)
    // The actor of a live row is the caller.
    expect(
      await scalar<string>(
        'select actor_id::text result from public.gold_movements where group_id = $1',
        [escort.group_id],
      ),
    ).toBe(dm)
  })

  it('feeds the Treasury snapshot: flows, manual adjustments, river and reward moments', async () => {
    await asUser(dm)
    const s = await scalar<
      Json & {
        flows: Json[]
        journal: { reconstructed_until: string | null; manual: Json[] }
        river: Json[]
        reward_moments_since_level: number
        promises: Json[]
      }
    >('select public.get_economy_snapshot($1) result', [c])
    expect(new Date(s.since as string).getTime()).toBe(new Date(levelThree).getTime())
    expect(s.flows).toEqual(
      [
        { character_id: arin, kind: 'purchase', gold_in: 0, gold_out: 30, count: 2 },
        { character_id: arin, kind: 'sale', gold_in: 5, gold_out: 0, count: 1 },
        { character_id: arin, kind: 'revert', gold_in: 10, gold_out: 0, count: 1 },
        { character_id: arin, kind: 'trade', gold_in: 0, gold_out: 5, count: 1 },
        { character_id: arin, kind: 'manual', gold_in: 3.34, gold_out: 8.34, count: 2 },
        { character_id: bea, kind: 'trade', gold_in: 5, gold_out: 0, count: 1 },
        { character_id: bea, kind: 'manual', gold_in: 15, gold_out: 2, count: 4 },
        { character_id: cato, kind: 'manual', gold_in: 15.33, gold_out: 7, count: 4 },
      ].sort((a, b) => a.character_id.localeCompare(b.character_id)),
    )
    expect(s.journal.reconstructed_until).toEqual(expect.any(String))
    expect(s.journal.manual).toEqual(
      [
        {
          character_id: bea,
          count: 2,
          unreasoned_count: 1,
          unreasoned_net: -2,
          last_at: expect.any(String),
        },
        {
          character_id: cato,
          count: 1,
          unreasoned_count: 1,
          unreasoned_net: 5,
          last_at: expect.any(String),
        },
      ].sort((a, b) => a.character_id.localeCompare(b.character_id)),
    )
    expect(s.reward_moments_since_level).toBe(2)
    expect(s.river).toEqual([
      {
        level: 2,
        from: expect.any(String),
        to: expect.any(String),
        sources: { award: 0, loot: 0, sale: 5, manual_in: 210 },
        sinks: { purchase: 20, charge: 0, manual_out: 0 },
        transfers: 10,
      },
      {
        level: 3,
        from: expect.any(String),
        to: null,
        sources: { award: 10, loot: 6.67, sale: 5, manual_in: 10 },
        sinks: { purchase: 20, charge: 8.34, manual_out: 2 },
        transfers: 5,
      },
    ])
    expect(s.promises).toEqual([
      expect.objectContaining({ quest_id: null, quest_status: null, gold: null, status: 'open' }),
    ])
  })

  it('refuses a raw gold update at commit and accepts one journaled in the same transaction', async () => {
    await asSystem()
    await expect(
      db.query(
        'update public.character_resources set gold = gold + 1, revision = revision + 1 where character_id = $1',
        [cato],
      ),
    ).rejects.toThrow(/Gold change without journal/)
    await expect(
      db.query(
        'update pre.character_resources set gold = gold + 1, revision = revision + 1 where character_id = $1',
        [cato],
      ),
    ).rejects.toThrow(/Gold change without journal/)
    // Going back to an earlier journaled balance and revision is refused: the revision must grow.
    const earlier = await scalar<{ balance: number; revision: number }>(
      `select jsonb_build_object('balance', balance_after, 'revision', resource_revision) result
         from public.gold_movements where character_id = $1
        order by resource_revision desc offset 1 limit 1`,
      [cato],
    )
    await expect(
      db.query(
        'update public.character_resources set gold = $2, revision = $3 where character_id = $1',
        [cato, earlier.balance, earlier.revision],
      ),
    ).rejects.toThrow(/Gold change without journal/)
    // A change that keeps the revision cannot reuse the journal row of that revision.
    await expect(
      db.query('update public.character_resources set gold = gold + 1 where character_id = $1', [
        cato,
      ]),
    ).rejects.toThrow(/Gold change without journal/)
    expect(await gold(cato)).toBe(23.33)
    await db.exec(`begin;
      update public.character_resources set gold = gold + 1, revision = revision + 1 where character_id = '${cato}';
      insert into public.gold_movements(campaign_id, character_id, delta, balance_after, resource_revision, kind)
        select campaign_id, character_id, 1, gold, revision, 'manual' from public.character_resources
         where character_id = '${cato}';
      commit;`)
    expect(await gold(cato)).toBe(24.33)
    // The legacy three-argument move_gold still journals, as 'unattributed'.
    await db.query('select private.move_gold($1, $2, -1)', [c, cato])
    expect((await journal(cato)).at(-1)).toMatchObject({
      kind: 'unattributed',
      delta: -1,
      balance_after: 23.33,
    })
    expect(await consistent()).toBe(0)
  })
})

describe('RYT-211 awards, charges and undo', () => {
  it('splits evenly to the cent, skipping characters a remainder cannot reach', async () => {
    await asUser(dm)
    const tiny = await rpc.award('public', c, {
      split: 'even',
      total: 0.02,
      characters: [arin, bea, cato],
      reason: 'Pennies',
    })
    expect(tiny.movements.map((m) => [m.character_id, m.delta])).toEqual([
      [arin, 0.01],
      [bea, 0.01],
    ])
    await rpc.undo('public', c, tiny.group_id)
    expect([await gold(arin), await gold(bea)]).toEqual([150, 68])
  })

  it('replays a request and refuses a changed payload or another account', async () => {
    await asUser(dm)
    const key = randomUUID()
    const payload = { split: 'each', lines: [{ character_id: arin, amount: 1 }], reason: 'Tip' }
    const first = await rpc.award('public', c, payload, key)
    expect(await rpc.award('public', c, payload, key)).toEqual(first)
    expect(await gold(arin)).toBe(151)
    await asUser(dm)
    await expect(rpc.award('public', c, { ...payload, reason: 'Other' }, key)).rejects.toThrow(
      /Request mismatch/,
    )
    // A request id already used as a gold batch elsewhere is refused too.
    await expect(
      rpc.charge('public', c, { lines: payload.lines, reason: 'x' }, key),
    ).rejects.toThrow(/Request mismatch/)
    await asUser(coDm)
    await expect(rpc.award('public', c, payload, key)).rejects.toThrow(/Request mismatch/)
    const undoKey = randomUUID()
    const undone = await rpc.undo('public', c, first.group_id, undoKey)
    expect(await rpc.undo('public', c, first.group_id, undoKey)).toEqual(undone)
    await expect(rpc.undo('public', c, first.group_id)).rejects.toThrow(/Already undone/)
    // An undo is not undone, and manual or reconstructed rows have no batch to undo.
    await expect(rpc.undo('public', c, undone.group_id)).rejects.toThrow(/Invalid state/)
    await expect(rpc.undo('public', c, randomUUID())).rejects.toThrow(/Invalid request/)
    expect(await gold(arin)).toBe(150)
  })

  it('refuses a charge that would leave any purse negative, writing nothing', async () => {
    const before = await liveCount()
    await asUser(dm)
    await expect(
      rpc.charge('public', c, {
        lines: [
          { character_id: arin, amount: 1 },
          { character_id: bea, amount: 68.01 },
        ],
        reason: 'Fine',
      }),
    ).rejects.toThrow(/Insufficient gold/)
    expect([await gold(arin), await gold(bea), await liveCount()]).toEqual([150, 68, before])
    // An undo that would leave a purse negative is refused too.
    await asUser(dm)
    const gift = await rpc.award('public', c, {
      split: 'each',
      lines: [{ character_id: bea, amount: 5 }],
      reason: 'Gift',
    })
    await rpc.charge('public', c, {
      lines: [{ character_id: bea, amount: 73 }],
      reason: 'Everything',
    })
    await expect(rpc.undo('public', c, gift.group_id)).rejects.toThrow(/Insufficient gold/)
    await rpc.award('public', c, {
      split: 'each',
      lines: [{ character_id: bea, amount: 68 }],
      reason: 'Back',
    })
  })

  it('validates payloads', async () => {
    await asUser(dm)
    const line = { character_id: arin, amount: 1 }
    for (const payload of [
      null,
      [],
      { split: 'each', lines: [line] },
      { split: 'each', lines: [line], reason: '' },
      { split: 'each', lines: [line], reason: 'x'.repeat(201) },
      { split: 'each', lines: [], reason: 'r' },
      { split: 'each', lines: [line, line], reason: 'r' },
      { split: 'each', lines: [{ ...line, amount: 0 }], reason: 'r' },
      { split: 'each', lines: [{ ...line, amount: -1 }], reason: 'r' },
      { split: 'each', lines: [{ ...line, amount: 0.001 }], reason: 'r' },
      { split: 'each', lines: [{ ...line, amount: 100000001 }], reason: 'r' },
      { split: 'each', lines: [{ ...line, amount: '1' }], reason: 'r' },
      { split: 'each', lines: [{ ...line, note: 'x' }], reason: 'r' },
      { split: 'each', lines: [line], reason: 'r', total: 1 },
      { split: 'even', total: 1, reason: 'r' },
      { split: 'even', total: 0, characters: [arin], reason: 'r' },
      { split: 'even', total: 1, characters: [arin, arin], reason: 'r' },
      { split: 'even', total: 1, characters: ['nope'], reason: 'r' },
      { split: 'half', total: 1, characters: [arin], reason: 'r' },
      { split: 'each', lines: [line], reason: 'r', quest_id: 'nope' },
      { split: 'each', lines: [line], reason: 'r', extra: true },
      { split: 'each', lines: [line], reason: 'r', pad: 'x'.repeat(17000) },
    ])
      await expect(rpc.award('public', c, payload)).rejects.toThrow(/Invalid request/)
    await expect(
      scalar('select public.award_gold($1, $2, null) result', [
        c,
        json({ split: 'each', lines: [line], reason: 'r' }),
      ]),
    ).rejects.toThrow(/Invalid request/)
    expect(await gold(arin)).toBe(150)
  })

  it('names foreign or unavailable characters, quests, encounters and promises', async () => {
    await asUser(dm)
    const each = (extra: Json, ch = arin) => ({
      split: 'each',
      lines: [{ character_id: ch, amount: 1 }],
      reason: 'r',
      ...extra,
    })
    await expect(rpc.award('public', c, each({}, foreignChar))).rejects.toThrow(
      /Character unavailable/,
    )
    await expect(
      rpc.award('public', c, { split: 'even', total: 1, characters: [foreignChar], reason: 'r' }),
    ).rejects.toThrow(/Character unavailable/)
    await expect(
      rpc.charge('public', c, { lines: [{ character_id: foreignChar, amount: 1 }], reason: 'r' }),
    ).rejects.toThrow(/Character unavailable/)
    await expect(rpc.award('public', c, each({ quest_id: foreignQuest }))).rejects.toThrow(
      /Quest unavailable/,
    )
    await expect(rpc.award('public', c, each({ encounter_id: randomUUID() }))).rejects.toThrow(
      /Encounter unavailable/,
    )
    await expect(rpc.award('public', c, each({ promise_id: randomUUID() }))).rejects.toThrow(
      /Promise unavailable/,
    )
    // Another campaign's batch is not found here.
    await asUser(dmB)
    const b = await rpc.award('public', cB, {
      split: 'each',
      lines: [{ character_id: foreignChar, amount: 2 }],
      reason: 'r',
    })
    await asUser(dm)
    await expect(rpc.undo('public', c, b.group_id)).rejects.toThrow(/Invalid request/)
    expect(await gold(foreignChar)).toBe(2)
    // Archived characters receive nothing.
    await asUser(dm)
    const ghost = await scalar<string>("select public.create_character($1, 'Ghost') result", [c])
    await db.query('select public.archive_character($1, $2)', [c, ghost])
    await expect(rpc.award('public', c, each({}, ghost))).rejects.toThrow(/Character unavailable/)
  })
})

describe('RYT-211 loot gold', () => {
  it('hands out items and gold in one request, replays, and keeps the old call', async () => {
    await asSystem()
    const potionRevision = await scalar<number>(
      'select revision::int result from public.item_definitions where id = $1',
      [potion],
    )
    await asUser(dm)
    const key = randomUUID()
    const allocations = [
      { character_id: cato, definition_id: potion, quantity: 1, revision: potionRevision },
    ]
    const gift = { lines: [{ character_id: cato, amount: 2.5 }] }
    const sent = await rpc.loot('public', c, allocations, gift, key)
    expect(sent.gold).toEqual({
      group_id: key,
      reason: null,
      movements: [expect.objectContaining({ delta: 2.5 })],
    })
    expect(await rpc.loot('public', c, allocations, gift, key)).toEqual(sent)
    expect(await gold(cato)).toBe(25.83)
    await asUser(dm)
    await expect(
      rpc.loot('public', c, allocations, { lines: [{ character_id: cato, amount: 3 }] }, key),
    ).rejects.toThrow(/Request mismatch/)
    await expect(rpc.loot('public', c, allocations, null, key)).rejects.toThrow(/Request mismatch/)
    // The four-argument call still works and answers as before.
    const plain = await scalar<Json>('select public.distribute_loot($1, $2, null, $3) result', [
      c,
      json(allocations),
      randomUUID(),
    ])
    expect(Object.keys(plain).sort()).toEqual(['allocations', 'batch_id'])
    await expect(rpc.loot('public', c, [], null)).rejects.toThrow(/Invalid allocations/)
    await expect(rpc.loot('public', c, [], gift, randomUUID(), 'Gold only')).rejects.toThrow(
      /Invalid allocations/,
    )
    for (const bad of [
      {},
      { lines: [] },
      { lines: gift.lines, reason: 5 },
      { lines: gift.lines, extra: 1 },
      [],
    ])
      await expect(rpc.loot('public', c, [], bad)).rejects.toThrow(/Invalid request/)
    await expect(
      rpc.loot('public', c, [], { lines: [{ character_id: foreignChar, amount: 1 }] }),
    ).rejects.toThrow(/Character unavailable/)
    // A stale item line rolls back the gold too.
    await expect(
      rpc.loot('public', c, [{ ...allocations[0], revision: potionRevision + 1 }], gift),
    ).rejects.toThrow(/Stale revision/)
    expect(await gold(cato)).toBe(25.83)
    // Loot gold is undoable.
    await asUser(dm)
    await rpc.undo('public', c, key)
    expect(await gold(cato)).toBe(23.33)
  })
})

describe('RYT-211 reward promises', () => {
  it('creates, edits, pays through an award, reopens on undo and settles by hand', async () => {
    await asUser(dm)
    const id = randomUUID()
    const key = randomUUID()
    const payload = { quest_id: quest, gold: 7, items_note: 'A map', promised_by: 'Mayor' }
    const created = await rpc.savePromise('public', c, id, 0, payload, key)
    expect(created).toMatchObject({
      id,
      quest_id: quest,
      quest_title: 'Bounty',
      quest_status: 'active',
      gold: 7,
      items_note: 'A map',
      promised_by: 'Mayor',
      status: 'open',
      revision: 1,
      paid_group: null,
    })
    expect(await rpc.savePromise('public', c, id, 0, payload, key)).toEqual(created)
    await expect(rpc.savePromise('public', c, id, 0, { ...payload, gold: 8 }, key)).rejects.toThrow(
      /Request mismatch/,
    )
    await expect(rpc.savePromise('public', c, id, 0, payload)).rejects.toThrow(/Stale revision/)
    const edited = await rpc.savePromise('public', c, id, 1, { ...payload, gold: 9 })
    expect(edited).toMatchObject({ gold: 9, revision: 2 })
    await expect(rpc.savePromise('public', c, id, 1, payload)).rejects.toThrow(/Stale revision/)

    const paid = await rpc.award('public', c, {
      split: 'each',
      lines: [{ character_id: arin, amount: 9 }],
      reason: 'Bounty paid',
      promise_id: id,
    })
    expect(paid.promise).toMatchObject({
      id,
      status: 'paid',
      revision: 3,
      paid_group: paid.group_id,
    })
    await asSystem()
    expect(
      await scalar<string>(
        'select quest_id::text result from public.gold_movements where group_id = $1',
        [paid.group_id],
      ),
    ).toBe(quest)
    await asUser(dm)
    await expect(
      rpc.award('public', c, {
        split: 'each',
        lines: [{ character_id: arin, amount: 1 }],
        reason: 'again',
        promise_id: id,
      }),
    ).rejects.toThrow(/Invalid state/)
    await expect(rpc.savePromise('public', c, id, 3, payload)).rejects.toThrow(/Invalid state/)
    // Paid with gold: reopened only by undoing the award.
    await expect(rpc.promiseStatus('public', c, id, 3, 'open')).rejects.toThrow(/Invalid state/)
    const undone = await rpc.undo('public', c, paid.group_id)
    expect(undone.promise).toMatchObject({
      id,
      status: 'open',
      revision: 4,
      paid_group: null,
      settled_at: null,
    })
    expect(await gold(arin)).toBe(150)

    await asUser(dm)
    const statusKey = randomUUID()
    const voided = await rpc.promiseStatus('public', c, id, 4, 'void', statusKey)
    expect(voided).toMatchObject({ status: 'void', revision: 5, settled_at: expect.any(String) })
    expect(await rpc.promiseStatus('public', c, id, 4, 'void', statusKey)).toEqual(voided)
    await expect(rpc.promiseStatus('public', c, id, 5, 'paid')).rejects.toThrow(/Invalid state/)
    await expect(rpc.promiseStatus('public', c, id, 4, 'open')).rejects.toThrow(/Stale revision/)
    await expect(rpc.promiseStatus('public', c, id, 5, 'lost')).rejects.toThrow(/Invalid request/)
    expect(await rpc.promiseStatus('public', c, id, 5, 'open')).toMatchObject({
      status: 'open',
      revision: 6,
    })
    expect(await rpc.promiseStatus('public', c, id, 6, 'paid')).toMatchObject({
      status: 'paid',
      revision: 7,
    })
    expect(await rpc.promiseStatus('public', c, id, 7, 'open')).toMatchObject({
      status: 'open',
      revision: 8,
    })

    expect((await rpc.promises('public', c, quest)).map((p) => p.id)).toEqual([id])
    expect((await rpc.promises('public', c)).map((p) => p.status)).toEqual(['open', 'open'])
    const continuity = await scalar<{ promises: Json[] }>(
      'select public.get_session_continuity($1) result',
      [c],
    )
    expect(continuity.promises).toHaveLength(2)
  })

  it('validates promises and keeps at most 200 open', async () => {
    await asUser(dm)
    for (const payload of [
      {},
      { gold: 0 },
      { gold: -1 },
      { gold: 'x' },
      { items_note: '' },
      { items_note: 'x'.repeat(2001) },
      { items_note: 'a', promised_by: 'x'.repeat(81) },
      { items_note: 'a', extra: 1 },
      { items_note: 'a', quest_id: 'nope' },
      [],
    ])
      await expect(rpc.savePromise('public', c, randomUUID(), 0, payload)).rejects.toThrow(
        /Invalid request/,
      )
    await expect(
      rpc.savePromise('public', c, randomUUID(), -1, { items_note: 'a' }),
    ).rejects.toThrow(/Invalid request/)
    await expect(
      rpc.savePromise('public', c, randomUUID(), 0, { items_note: 'a', quest_id: foreignQuest }),
    ).rejects.toThrow(/Quest unavailable/)
    await expect(
      rpc.savePromise('public', c, randomUUID(), 3, { items_note: 'a' }),
    ).rejects.toThrow(/Promise unavailable/)
    // A promise id of another campaign collides.
    await asUser(dmB)
    const foreign = randomUUID()
    await rpc.savePromise('public', cB, foreign, 0, { items_note: 'theirs' })
    await asUser(dm)
    await expect(rpc.savePromise('public', c, foreign, 0, { items_note: 'mine' })).rejects.toThrow(
      /Invalid request/,
    )
    await expect(rpc.promiseStatus('public', c, foreign, 1, 'void')).rejects.toThrow(
      /Promise unavailable/,
    )
    await expect(
      rpc.award('public', c, {
        split: 'each',
        lines: [{ character_id: arin, amount: 1 }],
        reason: 'r',
        promise_id: foreign,
      }),
    ).rejects.toThrow(/Promise unavailable/)
    await asSystem()
    await db.query(
      `insert into public.reward_promises(id, campaign_id, items_note)
       select gen_random_uuid(), $1, 'filler ' || n from generate_series(1, 198) n`,
      [c],
    )
    await asUser(dm)
    await expect(
      rpc.savePromise('public', c, randomUUID(), 0, { items_note: 'one too many' }),
    ).rejects.toThrow(/Quota exceeded/)
    await asSystem()
    await db.query("delete from public.reward_promises where items_note like 'filler %'")
  })
})

describe('RYT-211 journal reads', () => {
  it('pages without splitting a batch and filters by character', async () => {
    await asUser(dm)
    const all = await rpc.list('public', c, null, null, 200)
    await asSystem()
    expect(all.movements).toHaveLength(
      await scalar<number>(
        'select count(*)::int result from public.gold_movements where campaign_id = $1',
        [c],
      ),
    )
    expect(all.next_before).toBeNull()
    // The newest batch with several rows: the even award of Pennies was undone long ago; use a new one.
    await asUser(dm)
    const batch = await rpc.award('public', c, {
      split: 'even',
      total: 3,
      characters: [arin, bea, cato],
      reason: 'Split',
    })
    const page = await rpc.list('public', c, null, null, 1)
    expect(page.movements.map((m) => m.id)).toEqual(batch.movements.map((m) => m.id))
    expect(page.movements[0]).toMatchObject({
      kind: 'award',
      reason: 'Split',
      undone: false,
      character_name: 'Arin',
    })
    expect(page.next_before).toEqual(expect.any(String))
    const next = await rpc.list('public', c, null, page.next_before, 50)
    expect(next.movements.map((m) => m.id)).not.toContain(batch.movements[0]!.id)
    const mine = await rpc.list('public', c, cato, null, 200)
    expect(new Set(mine.movements.map((m) => m.character_id))).toEqual(new Set([cato]))
    expect((await rpc.list('public', c, foreignChar)).movements).toEqual([])
    for (const max of [0, 201, null])
      await expect(
        scalar('select public.list_gold_movements($1, null, null, $2) result', [c, max]),
      ).rejects.toThrow(/Invalid request/)
    await rpc.undo('public', c, batch.group_id)
    const after = await rpc.list('public', c, null, null, 10)
    expect(
      after.movements.filter((m) => m.group_id === batch.group_id).every((m) => m.undone),
    ).toBe(true)
  })
})

describe('RYT-211 access', () => {
  it('keeps both tables closed to every client, the DM included', async () => {
    for (const s of ['public', 'pre'])
      for (const table of [`${s}.gold_movements`, `${s}.reward_promises`]) {
        for (const who of [dm, player, outsider, dmB]) {
          await asUser(who)
          await expect(db.query(`select * from ${table}`)).rejects.toThrow(/permission denied/)
          await expect(db.query(`delete from ${table}`)).rejects.toThrow(/permission denied/)
          await expect(db.query(`update ${table} set campaign_id = campaign_id`)).rejects.toThrow(
            /permission denied/,
          )
        }
        await asAnon()
        await expect(db.query(`select * from ${table}`)).rejects.toThrow(/permission denied/)
      }
    await asUser(dm)
    await expect(
      db.query(
        `insert into public.gold_movements(campaign_id, character_id, delta, balance_after, resource_revision, kind)
         values ($1, $2, 1, 1, 999, 'manual')`,
        [c, arin],
      ),
    ).rejects.toThrow(/permission denied/)
    await expect(
      db.query("select private.move_gold($1, $2, 1, 'award', null)", [c, arin]),
    ).rejects.toThrow(/permission denied/)
    await asSystem()
    const security = await db.query<{ fn: string; definer: boolean; config: string[] }>(
      `select p.oid::regprocedure::text fn, p.prosecdef definer, p.proconfig config from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private', 'pre', 'pre_private')
          and p.proname in ('award_gold', 'charge_gold', 'undo_gold', 'list_gold_movements', 'save_reward_promise',
            'set_reward_promise_status', 'list_reward_promises', 'move_gold', 'gold_journal_guard', 'gold_lines',
            'gold_group_json', 'reward_promise_json', 'gold_refs', 'set_character_resources', 'distribute_loot')
        order by 1`,
    )
    expect(security.rows).toHaveLength(32)
    for (const row of security.rows)
      expect(row).toMatchObject({ definer: true, config: ['search_path=""'] })
    // Only these functions read the journal or the promises; none of them serves Players (the
    // quest projection for Players included). mcp_pending_preview reads it only for an undo_gold
    // change, a DM-only kind shown to the DM who asked for it (RYT-236); since RYT-242 that body is
    // mcp_pending_preview_base, which the new mcp_pending_preview hands every other kind.
    // RYT-247: claim_starting_kit only asks whether the Player's own character has a movement (and
    // whether a request id is taken); undo_starting_kit is DM-only. Since 20270215120000 the
    // movement question is private.starting_kit_block, which starting_kit_status turns into a
    // boolean about a character the caller may play. RYT-265: stash_begin asks whether a request id
    // is taken.
    expect(
      await scalar<string[]>(
        `select array_agg(distinct p.proname::text order by p.proname::text) result from pg_proc p
          where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
            and (p.prosrc like '%gold_movements%' or p.prosrc like '%reward_promises%')`,
      ),
    ).toEqual([
      'award_gold',
      'charge_gold',
      'claim_starting_kit',
      'delete_my_account',
      'distribute_loot',
      'export_my_data',
      'get_economy_snapshot',
      'get_session_continuity',
      'gold_group_json',
      'gold_journal_guard',
      'gold_refs',
      'list_gold_movements',
      'list_reward_promises',
      'mcp_pending_preview_base',
      'move_gold',
      'reward_promise_json',
      'save_reward_promise',
      'set_character_resources',
      'set_reward_promise_status',
      'starting_kit_block',
      'stash_begin',
      'undo_gold',
      'undo_starting_kit',
    ])
    // The own DM naming another campaign's quest or character gets nothing of it.
    await asUser(dm)
    expect(await rpc.promises('public', c, foreignQuest)).toEqual([])
    await expect(
      db.query('select public.set_character_resources($1,$2,0,999,0,0,0,$3,$4)', [
        c,
        foreignChar,
        randomUUID(),
        'mine now',
      ]),
    ).rejects.toThrow(/Character unavailable/)
    await expect(
      db.query('select public.set_character_resources($1,$2,0,999,0,0,0,$3)', [
        c,
        foreignChar,
        randomUUID(),
      ]),
    ).rejects.toThrow(/Character unavailable/)
    expect(await gold(foreignChar)).toBe(2)
    // The previous eight-argument call still works and writes a manual row without a reason.
    const before = await journal(cato)
    const [catoRevision, catoGold] = [await revision(cato), await gold(cato)]
    await asUser(dm)
    await db.query('select public.set_character_resources($1,$2,$3,$4,0,0,0,$5)', [
      c,
      cato,
      catoRevision,
      catoGold + 1,
      randomUUID(),
    ])
    expect((await journal(cato)).slice(before.length)).toEqual([
      expect.objectContaining({ kind: 'manual', delta: 1, reason: null, reconstructed: false }),
    ])
    await setResources(cato, (await gold(cato)) - 1)
    await asSystem()
    // The previous signatures are gone; only the new ones are granted.
    expect(
      await scalar<string[]>(
        `select array_agg(p.oid::regprocedure::text order by 1) result from pg_proc p
          where p.proname in ('set_character_resources', 'distribute_loot')
            and p.pronamespace = 'public'::regnamespace`,
      ),
    ).toEqual([
      'distribute_loot(uuid,jsonb,text,uuid,jsonb)',
      'set_character_resources(uuid,uuid,bigint,numeric,integer,integer,integer,uuid,text)',
    ])
  })

  it('refuses every RPC to anon, an outsider, a Player and a DM of another campaign, with own and foreign ids', async () => {
    for (const s of ['public', 'pre']) {
      await asSystem()
      const group = await scalar<string>(
        `select coalesce((select group_id::text from ${s}.gold_movements
            where campaign_id = $1 and kind = 'award' limit 1), $2) result`,
        [c, randomUUID()],
      )
      const foreignGroup = await scalar<string | null>(
        `select coalesce((select group_id::text from ${s}.gold_movements where campaign_id = $1 and kind = 'award' limit 1), $2) result`,
        [cB, randomUUID()],
      )
      const promise = await scalar<string>(
        `select id::text result from ${s}.reward_promises where campaign_id = $1 limit 1`,
        [c],
      )
      const rev = await scalar<number>(
        `select revision::int result from ${s}.character_resources where character_id = $1`,
        [arin],
      )
      const counts = async () => {
        await asSystem()
        return scalar<string>(
          `select (select count(*) from ${s}.gold_movements) || ':' || (select count(*) from ${s}.reward_promises)
            || ':' || (select string_agg(gold::text, ',' order by character_id) from ${s}.character_resources) result`,
        )
      }
      const before = await counts()
      for (const [camp, ch, g, p] of [
        [c, arin, group, promise],
        [c, foreignChar, foreignGroup, randomUUID()],
        [cB, foreignChar, foreignGroup, randomUUID()],
      ] as const) {
        const line = { character_id: ch, amount: 1 }
        const calls: [string, unknown[]][] = [
          [
            `select ${s}.award_gold($1, $2, $3)`,
            [camp, json({ split: 'each', lines: [line], reason: 'r' }), randomUUID()],
          ],
          [
            `select ${s}.award_gold($1, $2, $3)`,
            [camp, json({ split: 'even', total: 1, characters: [ch], reason: 'r' }), randomUUID()],
          ],
          [
            `select ${s}.charge_gold($1, $2, $3)`,
            [camp, json({ lines: [line], reason: 'r' }), randomUUID()],
          ],
          [`select ${s}.undo_gold($1, $2, $3)`, [camp, g, randomUUID()]],
          [`select ${s}.list_gold_movements($1, $2)`, [camp, ch]],
          [`select ${s}.list_gold_movements($1)`, [camp]],
          [
            `select ${s}.save_reward_promise($1, $2, 0, $3, $4)`,
            [camp, randomUUID(), json({ items_note: 'x' }), randomUUID()],
          ],
          [
            `select ${s}.save_reward_promise($1, $2, 1, $3, $4)`,
            [camp, p, json({ items_note: 'x' }), randomUUID()],
          ],
          [`select ${s}.set_reward_promise_status($1, $2, 1, 'void', $3)`, [camp, p, randomUUID()]],
          [`select ${s}.list_reward_promises($1)`, [camp]],
          [`select ${s}.list_reward_promises($1, $2)`, [camp, quest]],
          [`select ${s}.get_session_continuity($1)`, [camp]],
          [`select ${s}.get_economy_snapshot($1)`, [camp]],
          [
            `select ${s}.distribute_loot($1, '[]', null, $2, $3)`,
            [camp, randomUUID(), json({ lines: [line] })],
          ],
          [
            `select ${s}.set_character_resources($1, $2, $3, 999, 0, 0, 0, $4, 'r')`,
            [camp, ch, rev, randomUUID()],
          ],
        ]
        const actors: (string | null)[] =
          camp === c ? [null, outsider, player, peer, dmB] : [null, outsider, player, peer, dm]
        for (const who of actors) {
          if (who) await asUser(who)
          else await asAnon()
          for (const [sql, args] of calls)
            await expect(db.query(sql, args), `${s} ${sql} as ${who ?? 'anon'}`).rejects.toThrow(
              /Forbidden|permission denied/,
            )
        }
      }
      expect(await counts()).toBe(before)
    }
  })

  it('works in PRE against PRE rows only', async () => {
    const before = await gold(arin)
    await asUser(dm)
    const award = await rpc.award('pre', c, {
      split: 'each',
      lines: [{ character_id: arin, amount: 4 }],
      reason: 'PRE',
    })
    expect(award.movements).toEqual([expect.objectContaining({ delta: 4 })])
    expect(await gold(arin)).toBe(before)
    expect(await gold(arin, 'pre')).toBe(179)
    expect(await consistent('pre')).toBe(0)
    await asUser(dm)
    expect((await rpc.list('pre', c, arin, null, 1)).movements[0]).toMatchObject({ reason: 'PRE' })
    await rpc.undo('pre', c, award.group_id)
    expect(await gold(arin, 'pre')).toBe(175)
  })

  it('exports a Player the movements they made, the partner side of a trade included, without balances', async () => {
    await asUser(player)
    const exported = await scalar<{ gold_movements: Json[]; reward_promises: Json[] }>(
      'select public.export_my_data() result',
    )
    expect(exported.reward_promises).toEqual([])
    const kinds = exported.gold_movements.map(
      (m) => `${m.kind}:${m.character_id === arin ? 'arin' : 'other'}`,
    )
    expect(kinds).toContain('purchase:arin')
    expect(kinds).toContain('trade:other')
    expect(exported.gold_movements.every((m) => !('balance_after' in m))).toBe(true)
    expect(exported.gold_movements.every((m) => m.kind !== 'award' && m.kind !== 'charge')).toBe(
      true,
    )
  })

  it('clears the account from the journal and the promises when it is deleted, in both environments', async () => {
    for (const s of ['public', 'pre']) {
      await asUser(coDm)
      const award = await rpc.award(s, c, {
        split: 'each',
        lines: [{ character_id: cato, amount: 1 }],
        reason: 'Co',
      })
      const promise = randomUUID()
      await rpc.savePromise(s, c, promise, 0, { items_note: 'Co promise' })
      await asSystem()
      expect(
        await scalar<string>(
          `select actor_id::text result from ${s}.gold_movements where group_id = $1`,
          [award.group_id],
        ),
      ).toBe(coDm)
      const body = await scalar<string>(
        `select pg_get_functiondef('${s}.delete_my_account(text,uuid)'::regprocedure) result`,
      )
      expect(body).toContain(
        `update ${s}.gold_movements set actor_id = null where actor_id = viewer;`,
      )
      expect(body).toContain(
        `update ${s}.reward_promises set created_by = null where created_by = viewer;`,
      )
      // The export lists what the account did, without purse balances.
      await asUser(coDm)
      const exported = await scalar<{ gold_movements: Json[]; reward_promises: Json[] }>(
        `select ${s}.export_my_data() result`,
      )
      // The undo the co-DM made earlier in production is theirs too.
      expect(exported.gold_movements).toHaveLength(s === 'public' ? 2 : 1)
      expect(exported.gold_movements).toContainEqual({
        id: expect.any(String),
        campaign_id: c,
        character_id: cato,
        kind: 'award',
        delta: 1,
        reason: 'Co',
        group_id: award.group_id,
        created_at: expect.any(String),
      })
      expect(exported.reward_promises).toEqual([
        expect.objectContaining({
          id: promise,
          campaign_id: c,
          items_note: 'Co promise',
          status: 'open',
        }),
      ])
      await asUser(coDm)
      const key = randomUUID()
      await db.query(`select ${s}.prepare_account_deletion($1)`, [key])
      await db.query(`select ${s}.delete_my_account('DELETE', $1)`, [key])
      await asSystem()
      expect(
        (
          await db.query(`select actor_id from ${s}.gold_movements where group_id = $1`, [
            award.group_id,
          ])
        ).rows,
      ).toEqual([{ actor_id: null }])
      expect(
        (await db.query(`select created_by from ${s}.reward_promises where id = $1`, [promise]))
          .rows,
      ).toEqual([{ created_by: null }])
      if (s === 'public') {
        // Production deleted the Auth user; PRE shares it, so put it back for the PRE pass.
        await db.query(
          'insert into auth.users(id, email, email_confirmed_at, created_at) values ($1, $2, now(), now()) on conflict do nothing',
          [coDm, emails.get(coDm)],
        )
        await db.query(
          "insert into pre.campaign_members(campaign_id, user_id, role) values ($1, $2, 'dm') on conflict do nothing",
          [c, coDm],
        )
      }
    }
  })
})
