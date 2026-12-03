import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-212: the living market. The DM starts events that change listing prices of chosen
// categories in chosen shops, stacking by multiplication, and ends them, which restores every
// price the DM did not edit by hand meanwhile. Players read only the line meant for them.

// The app's preview formula, loaded through Vitest's alias (the tests' tsconfig does not compile
// application sources), so SQL and TypeScript are checked as one.
const marketPricingModule = '@/shared/lib/market-pricing'
const { priceUnderEvents } = (await import(/* @vite-ignore */ marketPricingModule)) as {
  priceUnderEvents: (base: number, percents: number[]) => number
}

const migration = '20270109120000_market_events.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type Change = {
  listing_id: string
  shop_id: string
  definition_id: string
  before: number
  after: number
}
type MarketEvent = Json & {
  id: string
  status: string
  revision: number
  listing_ids: string[]
  percent: number
}
type Started = { event: MarketEvent; changed: Change[] }
type Ended = { event: MarketEvent; restored: Change[]; kept: (Json & { listing_id: string })[] }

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

let dm: string, player: string, dmB: string, outsider: string, coDm: string
let c: string, cB: string, arin: string
let sword: string, potion: string, rope: string, foreignSword: string
let forge: string, port: string, hidden: string, empty: string, foreignShop: string
let forgeSword: string,
  forgePotion: string,
  portSword: string,
  portRope: string,
  hiddenSword: string

const start = (s: string, camp: string, id: string, payload: unknown, key: string = randomUUID()) =>
  scalar<Started>(`select ${s}.start_market_event($1, $2, $3, $4) result`, [
    camp,
    id,
    json(payload),
    key,
  ])
const end = (s: string, camp: string, id: string, revision: number, key: string = randomUUID()) =>
  scalar<Ended>(`select ${s}.end_market_event($1, $2, $3, $4) result`, [camp, id, revision, key])
const notes = (s: string, camp: string, shop: string) =>
  scalar<Json[]>(`select ${s}.get_shop_market_notes($1, $2) result`, [camp, shop])
const event = (payload: Json = {}) => ({
  name: 'Siege of Greyport',
  player_line: 'Weapons cost more',
  percent: 50,
  categories: ['weapon'],
  shop_ids: [forge, port],
  ...payload,
})

const listing = async (id: string, s = 'public') => {
  await asSystem()
  return (
    await db.query<{ price: number; revision: number }>(
      `select price::float8 price, revision::int revision from ${s}.shop_listings where id = $1`,
      [id],
    )
  ).rows[0]!
}
const price = async (id: string, s = 'public') => (await listing(id, s)).price
const states = async (s = 'public') => {
  await asSystem()
  return (
    await db.query<{ listing_id: string; base_price: number }>(
      `select listing_id, base_price::float8 base_price from ${s}.market_listing_state
        where campaign_id = $1 order by listing_id`,
      [c],
    )
  ).rows
}
const handEdit = async (id: string, shop: string, value: number) => {
  const { revision } = await listing(id)
  await asUser(dm)
  await db.query('select public.save_listing($1, $2, $3, $4, $5, $6)', [
    c,
    shop,
    id,
    revision,
    json({ price: value }),
    randomUUID(),
  ])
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
  dmB = await user('dmb')
  outsider = await user('outsider')
  coDm = await user('codm')
  await asUser(dm)
  c = await scalar<string>("select public.create_campaign('Greyport') result")
  arin = await scalar<string>("select public.create_character($1, 'Arin') result", [c])
  const invitation = await scalar<string>(
    'select public.invite_character_player($1, $2, $3) result',
    [c, arin, emails.get(player)],
  )
  await asUser(player)
  await db.query('select public.respond_campaign_invitation($1, true)', [invitation])
  await asSystem()
  await db.query(
    "insert into public.campaign_members(campaign_id, user_id, role) values ($1, $2, 'dm')",
    [c, coDm],
  )

  const item = async (camp: string, name: string, category: string) =>
    (
      await scalar<{ id: string }>(
        'select public.save_item_definition($1,null,null,$2,$3) result',
        [camp, json({ name, category, value_gp: 1, weight_tenths: 1 }), randomUUID()],
      )
    ).id
  const shop = (camp: string, name: string, visibility = 'party') =>
    scalar<string>('select public.save_shop($1,null,null,$2,$3) result', [
      camp,
      json({ name, visibility, mode: 'auto', resale_percent: 50 }),
      randomUUID(),
    ])
  const list = (camp: string, at: string, definition: string, value: number) =>
    scalar<string>('select public.save_listing($1,$2,null,null,$3,$4) result', [
      camp,
      at,
      json({ definition_id: definition, price: value }),
      randomUUID(),
    ])
  await asUser(dm)
  sword = await item(c, 'Sword', 'weapon')
  potion = await item(c, 'Potion', 'consumable')
  rope = await item(c, 'Rope', 'gear')
  forge = await shop(c, 'Anvil')
  port = await shop(c, 'Port')
  hidden = await shop(c, 'Back room', 'selected')
  empty = await shop(c, 'Empty stall')
  forgeSword = await list(c, forge, sword, 100)
  forgePotion = await list(c, forge, potion, 10)
  portSword = await list(c, port, sword, 1.13)
  portRope = await list(c, port, rope, 5)
  hiddenSword = await list(c, hidden, sword, 50)
  await asUser(dmB)
  cB = await scalar<string>("select public.create_campaign('Winter Keep') result")
  foreignSword = await item(cB, 'Sword', 'weapon')
  foreignShop = await shop(cB, 'Keep smithy')
  await list(cB, foreignShop, foreignSword, 30)

  // A PRE copied before this file receives the remapped DDL.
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

describe('RYT-212 market events', () => {
  let siege: string, fair: string

  it('applies an event to the listings in scope and stacks a second one by multiplying', async () => {
    siege = randomUUID()
    await asUser(dm)
    const first = await start('public', c, siege, event())
    expect(first.event).toMatchObject({
      id: siege,
      name: 'Siege of Greyport',
      player_line: 'Weapons cost more',
      percent: 50,
      categories: ['weapon'],
      status: 'active',
      revision: 1,
      ended_at: null,
    })
    expect(first.event.shop_ids).toEqual([forge, port].sort())
    expect(first.event.listing_ids).toEqual([forgeSword, portSword].sort())
    expect(first.changed).toEqual(
      expect.arrayContaining([
        { listing_id: forgeSword, shop_id: forge, definition_id: sword, before: 100, after: 150 },
        { listing_id: portSword, shop_id: port, definition_id: sword, before: 1.13, after: 1.7 },
      ]),
    )
    expect(first.changed).toHaveLength(2)
    // Other categories and shops keep their price.
    expect(await price(forgePotion)).toBe(10)
    expect(await price(portRope)).toBe(5)
    expect(await price(hiddenSword)).toBe(50)

    fair = randomUUID()
    await asUser(dm)
    const second = await start(
      'public',
      c,
      fair,
      event({ name: 'Arms fair', player_line: null, percent: 20 }),
    )
    // +50 % and +20 % make x1.8 of the price without events, rounded once.
    expect(await price(forgeSword)).toBe(180)
    expect(await price(portSword)).toBe(priceUnderEvents(1.13, [50, 20]))
    expect(await price(portSword)).toBe(2.03)
    expect(second.changed.map((x) => [x.before, x.after]).sort()).toEqual(
      [
        [1.7, 2.03],
        [150, 180],
      ].sort(),
    )
    expect(await states()).toEqual(
      [
        { listing_id: forgeSword, base_price: 100 },
        { listing_id: portSword, base_price: 1.13 },
      ].sort((a, b) => a.listing_id.localeCompare(b.listing_id)),
    )

    await asUser(dm)
    const snapshot = await scalar<{
      market_events: MarketEvent[]
      market_state: { listing_id: string; base_price: number }[]
    }>('select public.get_economy_snapshot($1) result', [c])
    expect(snapshot.market_events.map((e) => e.id)).toEqual([siege, fair])
    expect(Object.keys(snapshot.market_events[0]!).sort()).toEqual(
      [
        'id',
        'name',
        'player_line',
        'percent',
        'categories',
        'shop_ids',
        'status',
        'listing_ids',
        'started_at',
        'ended_at',
        'revision',
      ].sort(),
    )
    expect(snapshot.market_state).toHaveLength(2)
  })

  it('tells Players the line of the events in a shop they can see, never the name or the percent', async () => {
    await asUser(player)
    const lines = await notes('public', c, forge)
    expect(lines).toEqual([{ line: 'Weapons cost more' }])
    // The event name is the DM's: it never reaches a Player, with or without a line.
    expect(json(lines)).not.toMatch(/Siege|Arms fair|50/)
    expect(await notes('public', c, empty)).toEqual([])
    await expect(notes('public', c, hidden)).rejects.toThrow(/Forbidden/)
    await expect(notes('public', c, foreignShop)).rejects.toThrow(/Forbidden/)
    await asUser(dm)
    expect(await notes('public', c, port)).toHaveLength(1)
    expect(await notes('public', c, hidden)).toEqual([])
    for (const who of [outsider, dmB]) {
      await asUser(who)
      await expect(notes('public', c, forge)).rejects.toThrow(/Forbidden/)
    }
    await asAnon()
    await expect(notes('public', c, forge)).rejects.toThrow(/permission denied/)
  })

  it('ends one of two events under the other, keeping a price edited by hand', async () => {
    await handEdit(portSword, port, 3)
    await asUser(dm)
    const ended = await end('public', c, siege, 1)
    expect(ended.event).toMatchObject({ id: siege, status: 'ended', revision: 2 })
    expect(ended.event.ended_at).toEqual(expect.any(String))
    expect(ended.restored).toEqual([
      { listing_id: forgeSword, shop_id: forge, definition_id: sword, before: 180, after: 120 },
    ])
    expect(ended.kept).toEqual([
      { listing_id: portSword, shop_id: port, definition_id: sword, price: 3 },
    ])
    expect(await price(portSword)).toBe(3)
    expect(await states()).toEqual([{ listing_id: forgeSword, base_price: 100 }])

    await asUser(player)
    expect(await notes('public', c, forge)).toEqual([])

    await asUser(dm)
    const last = await end('public', c, fair, 1)
    expect(last.restored).toEqual([
      { listing_id: forgeSword, shop_id: forge, definition_id: sword, before: 120, after: 100 },
    ])
    // The hand-edited listing left the event logic when the first event ended.
    expect(last.kept).toEqual([])
    expect(await price(forgeSword)).toBe(100)
    expect(await price(portSword)).toBe(3)
    expect(await states()).toEqual([])
  })

  it('treats a Treasury fix as a hand edit and takes a hand-edited price as the new base', async () => {
    const shortage = randomUUID()
    await asUser(dm)
    await start(
      'public',
      c,
      shortage,
      event({ name: 'Shortage', percent: 100, categories: ['gear'], shop_ids: [port] }),
    )
    expect(await price(portRope)).toBe(10)
    const { revision } = await listing(portRope)
    await asUser(dm)
    await db.query('select public.apply_economy_fix($1, $2, $3)', [
      c,
      randomUUID(),
      json([{ kind: 'listing', listing_id: portRope, revision, price: 7 }]),
    ])
    // A second event on the edited listing starts from the price the DM left.
    const boom = randomUUID()
    await asUser(dm)
    await start(
      'public',
      c,
      boom,
      event({ name: 'Boom', percent: -50, categories: ['gear'], shop_ids: [port] }),
    )
    expect(await price(portRope)).toBe(priceUnderEvents(7, [100, -50]))
    expect(await states()).toEqual([{ listing_id: portRope, base_price: 7 }])
    await asUser(dm)
    expect((await end('public', c, boom, 1)).restored).toEqual([
      expect.objectContaining({ listing_id: portRope, before: 7, after: 14 }),
    ])
    await asUser(dm)
    expect((await end('public', c, shortage, 1)).restored).toEqual([
      expect.objectContaining({ listing_id: portRope, before: 14, after: 7 }),
    ])
    expect(await states()).toEqual([])
  })

  it('restores a price after orders, sales, reverts and stock edits made during the event', async () => {
    const plague = randomUUID()
    await asUser(dm)
    await start(
      'public',
      c,
      plague,
      event({ name: 'Plague', categories: ['consumable'], shop_ids: [forge] }),
    )
    expect(await price(forgePotion)).toBe(15)
    const before = await listing(forgePotion)
    // These writes move the revision and the stock, never the price.
    await asUser(dm)
    await db.query('select public.save_listing($1, $2, $3, $4, $5, $6)', [
      c,
      forge,
      forgePotion,
      before.revision,
      json({ stock: 5 }),
      randomUUID(),
    ])
    await asSystem()
    await db.query("select private.move_gold($1, $2, 100, 'manual', null)", [c, arin])
    const buy = async () => {
      await asUser(player)
      return scalar<{ order_id: string }>('select public.checkout($1,$2,$3,$4,$5,$6) result', [
        c,
        forge,
        arin,
        json([{ listing_id: forgePotion, quantity: 1 }]),
        '',
        randomUUID(),
      ])
    }
    const reverted = await buy()
    await asUser(dm)
    await db.query('select public.revert_order($1, $2, $3, $4)', [
      c,
      reverted.order_id,
      '',
      randomUUID(),
    ])
    await buy()
    await asUser(player)
    await db.query('select public.sell_to_shop($1,$2,$3,$4,$5,$6)', [
      c,
      forge,
      arin,
      json([{ definition_id: potion, quantity: 1 }]),
      '',
      randomUUID(),
    ])
    const after = await listing(forgePotion)
    expect(after.revision).toBeGreaterThanOrEqual(before.revision + 5)
    expect(after.price).toBe(15)

    await asUser(dm)
    const ended = await end('public', c, plague, 1)
    expect(ended.restored).toEqual([
      { listing_id: forgePotion, shop_id: forge, definition_id: potion, before: 15, after: 10 },
    ])
    expect(ended.kept).toEqual([])
    expect(await states()).toEqual([])
  })

  it('leaves a listing added during an event to the events started after it', async () => {
    // A shop lists a definition once: each listing gets its own shield.
    const addShield = async (name: string, value: number) => {
      await asUser(dm)
      const shield = (
        await scalar<{ id: string }>(
          'select public.save_item_definition($1,null,null,$2,$3) result',
          [c, json({ name, category: 'shield', value_gp: 1, weight_tenths: 1 }), randomUUID()],
        )
      ).id
      return scalar<string>('select public.save_listing($1,$2,null,null,$3,$4) result', [
        c,
        port,
        json({ definition_id: shield, price: value }),
        randomUUID(),
      ])
    }
    const older = await addShield('Shield', 20)
    await asUser(dm)
    const a = randomUUID()
    const b = randomUUID()
    await start('public', c, a, event({ name: 'A', categories: ['shield'], shop_ids: [port] }))
    expect(await price(older)).toBe(30)
    const later = await addShield('Buckler', 40)
    await asUser(dm)
    await start(
      'public',
      c,
      b,
      event({ name: 'B', percent: 20, categories: ['shield'], shop_ids: [port] }),
    )
    expect(await price(older)).toBe(36)
    expect(await price(later)).toBe(48)
    await asUser(dm)
    const endedA = await end('public', c, a, 1)
    expect(endedA.restored.map((x) => [x.listing_id, x.after])).toEqual([[older, 24]])
    expect(await price(later)).toBe(48)
    await asUser(dm)
    await end('public', c, b, 1)
    expect(await price(older)).toBe(20)
    expect(await price(later)).toBe(40)
    expect(await states()).toEqual([])
  })

  it('replays a request and refuses a changed payload, another account, an old revision and a second end', async () => {
    const id = randomUUID()
    const key = randomUUID()
    const payload = event({ categories: ['consumable'], shop_ids: [forge] })
    await asUser(dm)
    const first = await start('public', c, id, payload, key)
    expect(await price(forgePotion)).toBe(15)
    await asUser(dm)
    expect(await start('public', c, id, payload, key)).toEqual(first)
    // The same values, trimmed, are the same request.
    expect(
      await start(
        'public',
        c,
        id,
        { ...payload, categories: ['consumable'], name: ' Siege of Greyport ' },
        key,
      ),
    ).toEqual(first)
    expect(await price(forgePotion)).toBe(15)
    await asUser(dm)
    await expect(start('public', c, id, { ...payload, percent: 60 }, key)).rejects.toThrow(
      /Request mismatch/,
    )
    await asUser(coDm)
    await expect(start('public', c, id, payload, key)).rejects.toThrow(/Request mismatch/)
    // A used event id is not reused under a new request.
    await asUser(dm)
    await expect(start('public', c, id, payload)).rejects.toThrow(/Invalid request/)

    const endKey = randomUUID()
    await asUser(dm)
    await expect(end('public', c, id, 2)).rejects.toThrow(/Stale revision/)
    const ended = await end('public', c, id, 1, endKey)
    expect(await end('public', c, id, 1, endKey)).toEqual(ended)
    await expect(end('public', c, id, 1)).rejects.toThrow(/Stale revision/)
    await expect(end('public', c, id, 2)).rejects.toThrow(/Invalid state/)
    await asUser(coDm)
    await expect(end('public', c, id, 1, endKey)).rejects.toThrow(/Request mismatch/)
    expect(await price(forgePotion)).toBe(10)
  })

  it('keeps at most 20 active events per campaign', async () => {
    const ids = Array.from({ length: 20 }, () => randomUUID())
    await asUser(dm)
    for (const id of ids)
      await start('public', c, id, event({ categories: ['quest'], shop_ids: [empty] }))
    await expect(
      start('public', c, randomUUID(), event({ categories: ['quest'], shop_ids: [empty] })),
    ).rejects.toThrow(/Quota exceeded/)
    // Other campaigns have their own allowance.
    await asUser(dmB)
    const other = randomUUID()
    await start('public', cB, other, event({ shop_ids: [foreignShop] }))
    await end('public', cB, other, 1)
    await asUser(dm)
    for (const id of ids) await end('public', c, id, 1)
    await start('public', c, randomUUID(), event({ categories: ['quest'], shop_ids: [empty] }))
  })

  it('keeps at most 200 events per campaign, ended ones included', async () => {
    await asSystem()
    const count = await scalar<number>(
      'select count(*)::int result from public.market_events where campaign_id = $1',
      [c],
    )
    await db.query(
      `insert into public.market_events(id, campaign_id, name, percent, categories, shop_ids, status, ended_at)
       select gen_random_uuid(), $1, 'Old', 10, '{quest}', array[$2::uuid], 'ended', now()
         from generate_series(1, $3)`,
      [c, empty, 200 - count],
    )
    await asUser(dm)
    await expect(
      start('public', c, randomUUID(), event({ categories: ['quest'], shop_ids: [empty] })),
    ).rejects.toThrow(/Quota exceeded/)
    await asSystem()
    await db.query("delete from public.market_events where campaign_id = $1 and name = 'Old'", [c])
  })

  it('validates payloads', async () => {
    await asUser(dm)
    const archived = await scalar<string>('select public.save_shop($1,null,null,$2,$3) result', [
      c,
      json({ name: 'Closed', visibility: 'party', mode: 'auto', resale_percent: 0 }),
      randomUUID(),
    ])
    await db.query('select public.archive_shop($1, $2)', [c, archived])
    const invalid = [
      { ...event(), extra: 1 },
      { ...event(), name: 'x'.repeat(4100) },
      event({ name: '' }),
      event({ name: 'x'.repeat(81) }),
      event({ name: 7 }),
      event({ player_line: 'x'.repeat(161) }),
      event({ player_line: 3 }),
      event({ percent: 0 }),
      event({ percent: 301 }),
      event({ percent: -76 }),
      event({ percent: 1.5 }),
      event({ percent: '50' }),
      event({ categories: [] }),
      event({ categories: ['spell'] }),
      event({ categories: ['weapon', 'weapon'] }),
      event({ categories: 'weapon' }),
      event({ shop_ids: [] }),
      event({ shop_ids: [forge, forge] }),
      event({ shop_ids: ['not-a-uuid'] }),
      event({ shop_ids: Array.from({ length: 101 }, () => randomUUID()) }),
      [],
    ]
    for (const payload of invalid) {
      await asUser(dm)
      await expect(start('public', c, randomUUID(), payload), json(payload)).rejects.toThrow(
        /Invalid request/,
      )
    }
    for (const shops of [[foreignShop], [archived], [randomUUID()]]) {
      await asUser(dm)
      await expect(start('public', c, randomUUID(), event({ shop_ids: shops }))).rejects.toThrow(
        /Shop unavailable/,
      )
    }
    await asUser(dm)
    await expect(
      scalar('select public.start_market_event($1, $2, $3, null) result', [
        c,
        randomUUID(),
        json(event()),
      ]),
    ).rejects.toThrow(/Invalid request/)
    await expect(end('public', c, randomUUID(), 1)).rejects.toThrow(/Event unavailable/)
    // An empty Player line is no line.
    const quiet = await start(
      'public',
      c,
      randomUUID(),
      event({ player_line: '  ', categories: ['treasure'] }),
    )
    expect(quiet.event.player_line).toBeNull()
    await end('public', c, quiet.event.id, 1)
  })

  it('prices exactly as the app preview, rounding half up to the copper once', async () => {
    let seed = 212
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    const cases: [number, number[]][] = [
      [0.15, [50]],
      [1.13, [10, 10]],
      [0.07, [-25, -25]],
      [0.01, [-50]],
      [0.05, [-50]],
      [99.99, Array(20).fill(1)],
      [100000000, [300]],
      [99999999.99, [-75, 300]],
    ]
    for (let i = 0; i < 300; i++) {
      const base = (i % 3 === 0 ? next(100000000) : next(100000)) / 100
      const percents = Array.from({ length: next(5) }, () => {
        const p = next(376) - 75
        return p === 0 ? 1 : p
      })
      cases.push([base, percents])
    }
    await asSystem()
    const sql = await db.query<{ i: number; price: number }>(
      `select (x.ordinality - 1)::int i, private.market_price((x.value ->> 0)::numeric,
          array(select jsonb_array_elements_text(x.value -> 1)::integer))::float8 price
         from jsonb_array_elements($1::jsonb) with ordinality x order by x.ordinality`,
      [json(cases)],
    )
    expect(sql.rows.map((r) => r.price)).toEqual(cases.map(([b, p]) => priceUnderEvents(b, p)))
  })
})

describe('RYT-212 access', () => {
  it('keeps both tables closed to every client, the DM included', async () => {
    for (const s of ['public', 'pre'])
      for (const table of [`${s}.market_events`, `${s}.market_listing_state`]) {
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
    for (const s of ['private', 'pre_private']) {
      await asUser(dm)
      await expect(db.query(`select ${s}.market_price(1, '{50}')`)).rejects.toThrow(
        /permission denied/,
      )
      await expect(
        db.query(`select ${s}.market_percents($1, $2)`, [c, forgeSword]),
      ).rejects.toThrow(/permission denied/)
    }
    await asSystem()
    const security = await db.query<{ fn: string; definer: boolean; config: string[] }>(
      `select p.oid::regprocedure::text fn, p.prosecdef definer, p.proconfig config from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'pre')
          and p.proname in ('start_market_event', 'end_market_event', 'get_shop_market_notes')`,
    )
    expect(security.rows).toHaveLength(6)
    for (const row of security.rows) {
      expect(row.definer).toBe(true)
      expect(row.config).toEqual(['search_path=""'])
    }
  })

  it('refuses every RPC to anon, an outsider, a Player and a DM of another campaign', async () => {
    await asUser(dm)
    const open = randomUUID()
    await start('public', c, open, event({ categories: ['tool'] }))
    for (const s of ['public', 'pre']) {
      for (const who of [outsider, player, dmB]) {
        await asUser(who)
        await expect(start(s, c, randomUUID(), event())).rejects.toThrow(/Forbidden/)
        await expect(end(s, c, open, 1)).rejects.toThrow(/Forbidden/)
      }
      await asAnon()
      await expect(start(s, c, randomUUID(), event())).rejects.toThrow(/permission denied/)
      await expect(end(s, c, open, 1)).rejects.toThrow(/permission denied/)
      await expect(notes(s, c, forge)).rejects.toThrow(/permission denied/)
      // Their own campaign does not reach this one's shops or events.
      await asUser(dmB)
      await expect(start(s, cB, randomUUID(), event())).rejects.toThrow(/Shop unavailable/)
      await expect(end(s, cB, open, 1)).rejects.toThrow(/Event unavailable/)
      await expect(notes(s, cB, forge)).rejects.toThrow(/Forbidden/)
      await asUser(outsider)
      await expect(notes(s, c, forge)).rejects.toThrow(/Forbidden/)
    }
    await asUser(dm)
    await end('public', c, open, 1)
  })

  it('works in PRE against PRE rows only', async () => {
    const id = randomUUID()
    await asUser(dm)
    const started = await start('pre', c, id, event({ percent: 300 }))
    expect(started.changed).toHaveLength(2)
    expect(await price(forgeSword, 'pre')).toBe(400)
    expect(await price(forgeSword)).toBe(100)
    await asUser(player)
    expect(await notes('pre', c, forge)).toEqual([{ line: 'Weapons cost more' }])
    await asUser(dm)
    const snapshot = await scalar<{ market_events: MarketEvent[]; market_state: Json[] }>(
      'select pre.get_economy_snapshot($1) result',
      [c],
    )
    expect(snapshot.market_events.filter((e) => e.status === 'active').map((e) => e.id)).toEqual([
      id,
    ])
    expect(snapshot.market_state).toHaveLength(2)
    await asUser(dm)
    await end('pre', c, id, 1)
    expect(await price(forgeSword, 'pre')).toBe(100)
    expect(await states('pre')).toEqual([])
  })

  it('exports and clears the account that started events, in both environments', async () => {
    // PRE first: deleting the account in production removes the shared Auth user.
    for (const s of ['pre', 'public']) {
      const id = randomUUID()
      await asUser(coDm)
      await start(s, c, id, event({ name: 'Co event', categories: ['ammo'] }))
      const exported = await scalar<{ market_events: Json[] }>(
        `select ${s}.export_my_data() result`,
      )
      expect(exported.market_events).toEqual([
        {
          id,
          campaign_id: c,
          name: 'Co event',
          player_line: 'Weapons cost more',
          percent: 50,
          categories: ['ammo'],
          status: 'active',
          started_at: expect.any(String),
          ended_at: null,
        },
      ])
      await asUser(player)
      expect(
        (await scalar<{ market_events: Json[] }>(`select ${s}.export_my_data() result`))
          .market_events,
      ).toEqual([])
      await asSystem()
      const body = await scalar<string>(
        `select pg_get_functiondef('${s}.delete_my_account(text,uuid)'::regprocedure) result`,
      )
      expect(body).toContain(
        `update ${s}.market_events set created_by = null where created_by = viewer;`,
      )
      await asUser(coDm)
      const key = randomUUID()
      await db.query(`select ${s}.prepare_account_deletion($1)`, [key])
      await db.query(`select ${s}.delete_my_account('DELETE', $1)`, [key])
      await asSystem()
      expect(
        (await db.query(`select created_by from ${s}.market_events where id = $1`, [id])).rows,
      ).toEqual([{ created_by: null }])
    }
  })
})
