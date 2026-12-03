import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-208: the economy Treasury, phase 1. The DM (or a super admin with open admin access) reads
// one bounded snapshot of the campaign's economy and keeps a charter and the findings accepted as
// intended. Players, outsiders and other DMs get nothing; the tables are closed to every client.

// The app's own price formulas and pack references, loaded through Vitest's alias (the tests'
// tsconfig does not compile application sources), so SQL and TypeScript are checked as one.
const pricingModule = '@/shared/lib/pricing'
const packItemsModule = '@/features/inventory/domain/pack-items'
const { modifiedPrice, resalePrice } = (await import(/* @vite-ignore */ pricingModule)) as {
  modifiedPrice: (base: number, percent: number) => number
  resalePrice: (base: number, percent: number) => number
}
type CatalogueItem = {
  key: string
  costCp: number
  category: string
  pack?: { quantity: number; costCp: number }
}
const { buildItemCatalogue, itemReference } = (await import(
  /* @vite-ignore */ packItemsModule
)) as {
  buildItemCatalogue: (parts: { pack: unknown; entries: unknown[] }[]) => {
    items: CatalogueItem[]
  }
  itemReference: (
    pack: { srd: boolean; ref: string; slug: string },
    entryKey: string,
    legacyKey?: string,
  ) => string
}

const db = new PGlite()
type Json = Record<string, unknown>
type Snapshot = {
  version: number
  generated_at: string
  since: string
  partial: string[]
  campaign: {
    party_level: number | null
    level_since: string | null
    suggested_level: number | null
  }
  charter: Json
  characters: { id: string; name: string; status: string; level: number | null; gold: number }[]
  holdings: { character_id: string; definition_id: string; source: string; quantity: number }[]
  definitions: (Json & { id: string; pack: Json | null; properties: Json })[]
  pack_bases: { key: string; category: string; cost_gp: number; properties: Json }[]
  shops: (Json & { id: string; access: string[]; modifiers: Json[] })[]
  listings: (Json & { id: string; access: string[] })[]
  flows: { character_id: string; kind: string; gold_in: number; gold_out: number; count: number }[]
  level_history: {
    level: number
    at: string
    purses: { character_id: string; gold: number | null; purchases: number }[]
  }[]
  quests: Record<string, number>
  acknowledgements: Json[]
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
async function refused(sql: string, args: unknown[] = []) {
  await expect(db.query(sql, args)).rejects.toThrow(/Forbidden|permission denied/)
}

const snapshot = (c: string, since: string | null = null) =>
  scalar<Snapshot>('select public.get_economy_snapshot($1, $2) result', [c, since])
const saveCharter = (c: string, revision: number | null, payload: unknown, key = randomUUID()) =>
  scalar<Json>('select public.save_economy_charter($1, $2, $3, $4) result', [
    c,
    revision,
    json(payload),
    key,
  ])
const acknowledge = (c: string, id: string, payload: unknown, key = randomUUID()) =>
  scalar<Json>('select public.acknowledge_finding($1, $2, $3, $4) result', [
    c,
    id,
    json(payload),
    key,
  ])
const revoke = (c: string, id: string, key = randomUUID()) =>
  scalar<Json>('select public.revoke_acknowledgement($1, $2, $3) result', [c, id, key])

const charter = {
  wealth_factor: 2,
  magic_factor: 0.5,
  price_index: 1.2,
  tolerance: 'loose',
  rewards_per_level: 6,
  custom_curve: null,
}
const ack = (rule: string, subject: string, extra: Json = {}) => ({
  rule,
  subject,
  fingerprint: 'm1:resale.60|price.15',
  rules_version: 1,
  note: 'The guild buys high on purpose',
  ...extra,
})

let dm: string, player: string, peer: string, dmB: string, outsider: string, admin: string
let c: string, cB: string
let arin: string, bea: string, cato: string, old: string

// Content packs: written as the library would leave them (published, public, version 1).
async function pack(slug: string, title: string, entries: Json[]) {
  await asSystem()
  const id = await scalar<string>(
    `insert into public.content_packs(slug, title_en, title_es, visibility, version, published_at)
     values ($1, $2, $2, 'public', 1, now()) returning id result`,
    [slug, title],
  )
  for (const e of entries)
    await db.query(
      `insert into public.content_entry_versions(pack_id, kind, key, version, name_en, name_es, data)
       values ($1, 'item', $2, 1, $3, $3, $4)`,
      [id, e.key, e.name ?? e.key, json(e.data)],
    )
  return id
}
async function enable(campaignId: string, packId: string) {
  await asSystem()
  await db.query(
    `insert into public.campaign_content(campaign_id, pack_id, category, version, enabled)
     values ($1, $2, 'items', 1, true)
     on conflict (campaign_id, pack_id, category) do update set enabled = true, version = 1`,
    [campaignId, packId],
  )
}
const entry = (key: string, index: Json, name = key) => ({
  key,
  name,
  data: { index: { icon: 'sword', slot_kind: 'none', weightLb: 1, properties: {}, ...index } },
})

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
  for (const file of files) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  await db.exec(relaxQuotasSql)

  dm = await user('dm')
  player = await user('player')
  peer = await user('peer')
  dmB = await user('dmb')
  outsider = await user('outsider')
  admin = await user('admin')
  c = await campaign(dm, 'Market town')
  cB = await campaign(dmB, 'Winter Keep')
  arin = await character(c, dm, 'Arin')
  bea = await character(c, dm, 'Bea')
  cato = await character(c, dm, 'Cato')
  old = await character(c, dm, 'Old Tom')
  await assign(c, dm, arin, player)
  await assign(c, dm, bea, peer)
  await asSystem()
  await db.query('insert into private.super_admins(user_id) values ($1)', [admin])
}, 180000)
afterAll(() => db.close())

describe('RYT-208 access', () => {
  it('keeps both tables closed to every client, the DM included', async () => {
    for (const table of ['public.economy_charters', 'public.economy_acknowledgements']) {
      for (const who of [dm, player, outsider]) {
        await asUser(who)
        await refused(`select * from ${table}`)
        await refused(`delete from ${table}`)
        await refused(`update ${table} set campaign_id = campaign_id`)
      }
      await asAnon()
      await refused(`select * from ${table}`)
    }
    await asUser(dm)
    await refused('insert into public.economy_charters(campaign_id) values ($1)', [c])
    await refused(
      `insert into public.economy_acknowledgements(id, campaign_id, rule, subject, fingerprint, rules_version)
       values ($1, $2, 'M1', 'x', 'y', 1)`,
      [randomUUID(), c],
    )
    for (const fn of [
      'private.economy_charter_json($1)',
      'private.economy_ack_json($1)',
      'private.economy_pack_prices($1)',
    ])
      await refused(`select ${fn}`, [c])
    await asSystem()
    const security = await db.query<{ fn: string; definer: boolean; config: string[] }>(
      `select p.oid::regprocedure::text fn, p.prosecdef definer, p.proconfig config from pg_proc p
        where p.proname in ('get_economy_snapshot', 'save_economy_charter', 'acknowledge_finding',
          'revoke_acknowledgement', 'economy_charter_json', 'economy_ack_json', 'economy_pack_prices')
        order by 1`,
    )
    expect(security.rows).toHaveLength(7)
    for (const row of security.rows)
      expect(row).toMatchObject({ definer: true, config: ['search_path=""'] })
  })

  it('refuses every RPC to anon, an outsider, a Player and a DM of another campaign', async () => {
    const calls: [string, unknown[]][] = [
      ['select public.get_economy_snapshot($1)', [c]],
      ['select public.get_economy_snapshot($1, now())', [c]],
      ['select public.save_economy_charter($1, 0, $2, $3)', [c, json(charter), randomUUID()]],
      [
        'select public.acknowledge_finding($1, $2, $3, $4)',
        [c, randomUUID(), json(ack('M1', 'shop:x')), randomUUID()],
      ],
      ['select public.revoke_acknowledgement($1, $2, $3)', [c, randomUUID(), randomUUID()]],
    ]
    for (const who of [null, outsider, player, peer, dmB, admin]) {
      if (who) await asUser(who)
      else await asAnon()
      for (const [sql, args] of calls) await refused(sql, args)
    }
    // Nothing was written by the refused calls.
    await asSystem()
    expect(
      await scalar<number>(
        `select ((select count(*) from public.economy_charters)
          + (select count(*) from public.economy_acknowledgements))::int result`,
      ),
    ).toBe(0)
  })

  it('refuses a former Player, a demoted co-DM and an admin whose access expired', async () => {
    const former = await user('former')
    const codm = await user('codm')
    await asSystem()
    await db.query(
      `insert into public.campaign_members(campaign_id, user_id, role) values ($1, $2, 'player'), ($1, $3, 'dm')`,
      [c, former, codm],
    )
    await asUser(codm)
    expect((await snapshot(c)).version).toBe(1)
    await asSystem()
    await db.query(
      'update public.campaign_members set active = false where campaign_id = $1 and user_id = $2',
      [c, former],
    )
    await db.query(
      "update public.campaign_members set role = 'player' where campaign_id = $1 and user_id = $2",
      [c, codm],
    )
    await asUser(admin)
    await db.query('select public.admin_enter_campaign($1)', [c])
    expect((await snapshot(c)).version).toBe(1)
    await asSystem()
    await db.query(
      `update private.admin_campaign_access set started_at = now() - interval '3 hours',
         expires_at = now() - interval '1 hour' where campaign_id = $1 and user_id = $2 and ended_at is null`,
      [c, admin],
    )
    for (const who of [former, codm, admin]) {
      await asUser(who)
      await refused('select public.get_economy_snapshot($1)', [c])
      await refused('select public.save_economy_charter($1, 0, $2, $3)', [
        c,
        json(charter),
        randomUUID(),
      ])
      await refused('select public.acknowledge_finding($1, $2, $3, $4)', [
        c,
        randomUUID(),
        json(ack('M1', 'shop:x')),
        randomUUID(),
      ])
      await refused('select public.revoke_acknowledgement($1, $2, $3)', [
        c,
        randomUUID(),
        randomUUID(),
      ])
    }
    await asSystem()
    await db.query(
      'delete from public.campaign_members where campaign_id = $1 and user_id = any($2)',
      [c, [former, codm]],
    )
  })

  it('lets a super admin read and write while admin access is open, as a DM', async () => {
    await asUser(admin)
    await refused('select public.get_economy_snapshot($1)', [cB])
    await db.query('select public.admin_enter_campaign($1)', [cB])
    const snap = await snapshot(cB)
    expect(snap).toMatchObject({ version: 1, charter: { revision: 0 } })
    expect(await saveCharter(cB, 0, charter)).toMatchObject({ revision: 1, wealth_factor: 2 })
    const id = randomUUID()
    expect(await acknowledge(cB, id, ack('C1', `definition:${id}`))).toMatchObject({ id })
    expect(await revoke(cB, id)).toEqual({ id, revoked: true })
    await db.query('select public.admin_exit_campaign($1)', [cB])
    await refused('select public.get_economy_snapshot($1)', [cB])
    await asUser(dmB)
    expect((await snapshot(cB)).charter).toMatchObject({ revision: 1, tolerance: 'loose' })
  })
})

describe('RYT-208 snapshot', () => {
  let srd: string
  let potion: string, sword: string, ring: string, arrows: string, trinket: string
  let retired: string, unpriced: string
  let market: string, guild: string, vault: string
  let potionAt: string, swordAt: string, ringAt: string, guildSword: string, vaultPotion: string
  let levelThree: string, levelFour: string

  const definition = async (item: Json) =>
    (
      await scalar<{ id: string }>(
        'select public.save_item_definition($1,null,null,$2,$3) result',
        [c, json({ weight_tenths: 10, ...item }), randomUUID()],
      )
    ).id
  const shop = (item: Json) =>
    scalar<string>('select public.save_shop($1,null,null,$2,$3) result', [
      c,
      json(item),
      randomUUID(),
    ])
  const listing = (s: string, item: Json) =>
    scalar<string>('select public.save_listing($1,$2,null,null,$3,$4) result', [
      c,
      s,
      json(item),
      randomUUID(),
    ])
  const buy = async (who: string, s: string, ch: string, lines: unknown[]) => {
    await asUser(who)
    return scalar<{ order_id: string; total: number; status: string }>(
      'select public.checkout($1,$2,$3,$4,$5,$6) result',
      [c, s, ch, json(lines), '', randomUUID()],
    )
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
    srd = await pack('srd-5-2-1', 'SRD 5.2.1', [
      entry('longsword', {
        key: 'longsword',
        category: 'weapon',
        costCp: 1500,
        properties: { dice: '1d8', damageType: 'slashing', mastery: 'sap' },
      }),
      entry('plate-armor', {
        key: 'plateArmor',
        category: 'armor',
        costCp: 150000,
        properties: { base: 18, armorType: 'heavy', strReq: 15 },
      }),
      entry('arrows', {
        key: 'arrows',
        category: 'ammo',
        costCp: 5,
        pack: { quantity: 20, weightLb: 1, costCp: 100 },
      }),
      entry('flame-tongue', { category: 'weapon', rarity: 'rare', costCp: 0 }),
    ])
    await enable(c, srd)

    await asUser(dm)
    potion = await definition({ name: 'Healing potion', category: 'consumable', value_gp: 50 })
    sword = await definition({
      name: 'Longsword',
      category: 'weapon',
      value_gp: 15,
      slot_kind: 'one_hand',
      properties: { dice: '1d8', damageType: 'slashing', attackBonus: 1, finesse: false },
    })
    ring = await definition({ name: 'Ring of warmth', category: 'treasure', value_gp: 300 })
    arrows = await definition({ name: 'Arrows', category: 'ammo', value_gp: 0.05 })
    trinket = await definition({ name: 'Trinket', category: 'treasure', value_gp: 5 })
    retired = await definition({ name: 'Retired', category: 'gear', value_gp: 3 })
    unpriced = await definition({ name: 'Unpriced', category: 'gear' })
    await asSystem()
    await db.query("update public.item_definitions set basic_key = 'longsword' where id = $1", [
      sword,
    ])
    await db.query("update public.item_definitions set basic_key = 'arrows' where id = $1", [
      arrows,
    ])
    await db.query('update public.item_definitions set archived = true where id = $1', [retired])

    await asUser(dm)
    market = await shop({
      name: 'Market',
      visibility: 'party',
      mode: 'auto',
      resale_percent: 60,
      kind: 'General',
    })
    guild = await shop({ name: 'Guild', visibility: 'party', mode: 'approval', resale_percent: 0 })
    vault = await shop({ name: 'Vault', visibility: 'hidden', mode: 'auto', resale_percent: 50 })
    potionAt = await listing(market, { definition_id: potion, price: 50, stock: 5 })
    swordAt = await listing(market, { definition_id: sword, price: 15 })
    ringAt = await listing(market, {
      definition_id: ring,
      price: 300,
      visibility: 'selected',
      access: [arin],
    })
    guildSword = await listing(guild, { definition_id: sword, price: 20 })
    vaultPotion = await listing(vault, { definition_id: potion, price: 40 })
    await db.query('select public.set_shop_modifier($1,$2,$3,-50)', [c, market, arin])

    // Sheets, an absent and an archived character, starting purses.
    await asSystem()
    for (const [ch, status, level] of [
      [arin, 'complete', 4],
      [bea, 'draft', 7],
      [cato, 'complete', 9],
    ] as const)
      await db.query(
        `update public.character_sheets set status = $3, level = $4
          where character_id = $1 and campaign_id = $2`,
        [ch, c, status, level],
      )
    // RYT-211: gold changes only with its journal row (the deferred guard refuses a raw update).
    for (const [ch, gold] of [
      [arin, 200],
      [bea, 40],
    ] as const)
      await db.query(
        `select private.move_gold(campaign_id, character_id, $2 - gold, 'manual', null)
           from public.character_resources where character_id = $1 and gold <> $2`,
        [ch, gold],
      )
    await asUser(dm)
    await db.query('select public.set_character_absent($1, $2, true)', [c, cato])
    await db.query('select public.archive_character($1, $2)', [c, old])
    await db.query('select public.grant_item($1,$2,$3,$4,$5)', [c, arin, sword, 2, randomUUID()])
    await db.query('select public.grant_item($1,$2,$3,$4,$5)', [c, old, ring, 1, randomUUID()])

    levelThree = await partyLevel(3)
    await buy(player, market, arin, [{ listing_id: potionAt, quantity: 1 }]) // 25 at -50 %
    levelFour = await partyLevel(4)

    // Since the last level-up: a purchase reverted, a purchase, a sale, a trade, a manual edit.
    const reverted = await buy(player, market, arin, [{ listing_id: potionAt, quantity: 2 }])
    await asUser(dm)
    await db.query('select public.revert_order($1,$2,$3,$4)', [
      c,
      reverted.order_id,
      '',
      randomUUID(),
    ])
    await buy(player, market, arin, [{ listing_id: potionAt, quantity: 1 }])
    await asUser(player)
    await db.query('select public.sell_to_shop($1,$2,$3,$4,$5,$6)', [
      c,
      market,
      arin,
      json([{ definition_id: sword, quantity: 1 }]),
      '',
      randomUUID(),
    ])
    const trade = await scalar<{ trade_id: string }>(
      'select public.invite_trade($1,$2,$3,$4) result',
      [c, arin, bea, randomUUID()],
    )
    await asUser(peer)
    await db.query('select public.respond_trade_invite($1,$2,true,$3)', [
      c,
      trade.trade_id,
      randomUUID(),
    ])
    await asUser(player)
    await db.query('select public.set_trade_offer($1,$2,$3,1,$4,10,$5)', [
      c,
      trade.trade_id,
      arin,
      '[]',
      randomUUID(),
    ])
    await asUser(peer)
    await db.query('select public.confirm_trade($1,$2,$3,2,$4)', [
      c,
      trade.trade_id,
      bea,
      randomUUID(),
    ])
    await asUser(player)
    await db.query('select public.confirm_trade($1,$2,$3,2,$4)', [
      c,
      trade.trade_id,
      arin,
      randomUUID(),
    ])
    await asSystem()
    const revision = await scalar<number>(
      'select revision::int result from public.character_resources where character_id = $1',
      [bea],
    )
    await asUser(dm)
    await db.query('select public.set_character_resources($1,$2,$3,80,0,0,0,$4)', [
      c,
      bea,
      revision,
      randomUUID(),
    ])
    // A second stack of the same definition and source is summed into one holding.
    await asSystem()
    await db.query(
      `insert into public.inventory_items(campaign_id, character_id, definition_id, quantity, source)
       values ($1, $2, $3, 3, 'dm')`,
      [c, arin, sword],
    )
    for (const [status, n] of [
      ['active', 2],
      ['completed', 1],
      ['rumour', 1],
    ] as const)
      for (let i = 0; i < n; i++)
        await db.query(
          `insert into public.quests(id, campaign_id, title, status) values ($1, $2, $3, $4)`,
          [randomUUID(), c, `${status} ${i}`, status],
        )
  }, 120000)

  it('describes the party: characters, levels, purses and holdings', async () => {
    await asUser(dm)
    const s = await snapshot(c)
    expect(s.version).toBe(1)
    expect(s.partial).toEqual([])
    expect(s.campaign).toEqual({
      party_level: 4,
      level_since: expect.any(String),
      suggested_level: 4,
    })
    expect(new Date(s.campaign.level_since!).getTime()).toBe(new Date(levelFour).getTime())
    expect(new Date(s.since).getTime()).toBe(new Date(levelFour).getTime())
    expect(s.charter).toEqual({
      wealth_factor: 1,
      magic_factor: 1,
      price_index: 1,
      tolerance: 'normal',
      rewards_per_level: 8,
      custom_curve: null,
      revision: 0,
    })
    // 200 - 25 - 50 + 50 - 25 + 9 - 10 = 149; Bea 40 + 10, then set to 80 by the DM.
    expect(s.characters).toEqual([
      { id: arin, name: 'Arin', status: 'active', level: 4, gold: 149 },
      { id: bea, name: 'Bea', status: 'active', level: null, gold: 80 },
      { id: cato, name: 'Cato', status: 'absent', level: 9, gold: 0 },
    ])
    expect(s.holdings.filter((h) => h.character_id === old)).toEqual([])
    expect(s.holdings.filter((h) => h.character_id === arin)).toEqual(
      [
        { character_id: arin, definition_id: potion, source: 'shop', quantity: 2 },
        { character_id: arin, definition_id: sword, source: 'dm', quantity: 4 },
      ].sort((a, b) => a.definition_id.localeCompare(b.definition_id)),
    )
    expect(s.quests).toEqual({ rumour: 1, active: 2, completed: 1, failed: 0 })
    expect(s.acknowledgements).toEqual([])
  })

  it('lists definitions with revision, the read properties and the pack price', async () => {
    await asUser(dm)
    const s = await snapshot(c)
    const ids = s.definitions.map((d) => d.id)
    // Held or listed first, then the rest that carry a value; never archived-only or unpriced.
    expect(new Set(ids)).toEqual(new Set([potion, sword, ring, arrows, trinket]))
    expect(ids.slice(-2).sort()).toEqual([arrows, trinket].sort())
    expect(ids).not.toContain(retired)
    expect(ids).not.toContain(unpriced)
    const byId = Object.fromEntries(s.definitions.map((d) => [d.id, d]))
    expect(byId[sword]).toEqual({
      id: sword,
      name: 'Longsword',
      translations: null,
      category: 'weapon',
      rarity: 'common',
      value_gp: 15,
      basic_key: 'longsword',
      origin: 'dm',
      is_template: false,
      archived: false,
      revision: expect.any(Number),
      properties: { dice: '1d8', damageType: 'slashing', attackBonus: 1 },
      pack: { cost_gp: 15, lot_quantity: null, lot_gp: null },
    })
    expect(byId[arrows]!.pack).toEqual({ cost_gp: 0.05, lot_quantity: 20, lot_gp: 1 })
    expect(byId[potion]!.pack).toBeNull()
    await asSystem()
    const revisions = await scalar<Record<string, number>>(
      `select jsonb_object_agg(id, revision) result from public.item_definitions where campaign_id = $1`,
      [c],
    )
    for (const d of s.definitions) expect(d.revision).toBe(revisions[d.id])
    // Mundane weapons, armor and shields of the enabled packs, with the properties the rules read.
    expect(s.pack_bases).toEqual([
      {
        key: 'longsword',
        category: 'weapon',
        cost_gp: 15,
        properties: { dice: '1d8', damageType: 'slashing' },
      },
      {
        key: 'plateArmor',
        category: 'armor',
        cost_gp: 1500,
        properties: { base: 18, armorType: 'heavy' },
      },
    ])
  })

  it('lists shops and listings with access, modifiers and revisions, hidden ones included', async () => {
    await asUser(dm)
    const s = await snapshot(c)
    await asSystem()
    const shopRevisions = await scalar<Record<string, number>>(
      'select jsonb_object_agg(id, revision) result from public.shops where campaign_id = $1',
      [c],
    )
    const listingRevisions = await scalar<Record<string, number>>(
      'select jsonb_object_agg(id, revision) result from public.shop_listings where campaign_id = $1',
      [c],
    )
    expect(s.shops).toEqual([
      {
        id: guild,
        name: 'Guild',
        kind: null,
        visibility: 'party',
        mode: 'approval',
        resale_percent: 0,
        is_open: true,
        revision: shopRevisions[guild],
        access: [],
        modifiers: [],
      },
      {
        id: market,
        name: 'Market',
        kind: 'General',
        visibility: 'party',
        mode: 'auto',
        resale_percent: 60,
        is_open: true,
        revision: shopRevisions[market],
        access: [],
        modifiers: [{ character_id: arin, percent: -50 }],
      },
      {
        id: vault,
        name: 'Vault',
        kind: null,
        visibility: 'hidden',
        mode: 'auto',
        resale_percent: 50,
        is_open: true,
        revision: shopRevisions[vault],
        access: [],
        modifiers: [],
      },
    ])
    const byId = Object.fromEntries(s.listings.map((l) => [l.id, l]))
    expect(Object.keys(byId).sort()).toEqual(
      [potionAt, swordAt, ringAt, guildSword, vaultPotion].sort(),
    )
    // Stock 5, minus 1, 2 reverted (restocked) and 1: 3 left.
    expect(byId[potionAt]).toEqual({
      id: potionAt,
      shop_id: market,
      definition_id: potion,
      price: 50,
      stock: 3,
      visibility: 'shop',
      revision: listingRevisions[potionAt],
      access: [],
    })
    expect(byId[ringAt]).toMatchObject({ visibility: 'selected', access: [arin], stock: null })
    expect(byId[vaultPotion]).toMatchObject({ shop_id: vault, price: 40 })
    for (const l of s.listings) expect(l.revision).toBe(listingRevisions[l.id])
  })

  it('aggregates gold flows by character and kind since the last level-up', async () => {
    await asUser(dm)
    const s = await snapshot(c)
    expect(s.flows).toEqual(
      [
        { character_id: arin, kind: 'purchase', gold_in: 0, gold_out: 75, count: 2 },
        { character_id: arin, kind: 'sale', gold_in: 9, gold_out: 0, count: 1 },
        { character_id: arin, kind: 'revert', gold_in: 50, gold_out: 0, count: 1 },
        { character_id: arin, kind: 'trade', gold_in: 0, gold_out: 10, count: 1 },
        { character_id: bea, kind: 'trade', gold_in: 10, gold_out: 0, count: 1 },
        { character_id: bea, kind: 'manual', gold_in: 30, gold_out: 0, count: 1 },
      ].sort((a, b) => a.character_id.localeCompare(b.character_id)),
    )
    // An earlier date brings in the purchase before level 4 and the starting purses set by hand.
    const wider = await snapshot(c, levelThree)
    expect(wider.flows).toContainEqual({
      character_id: arin,
      kind: 'purchase',
      gold_in: 0,
      gold_out: 100,
      count: 3,
    })
    // Never past a year back.
    const old = await snapshot(c, '2000-01-01T00:00:00Z')
    expect(old.partial).toEqual(['history'])
    expect(Date.now() - new Date(old.since).getTime()).toBeLessThan(366 * 86400000)
  })

  it('keeps the purses at each level-up', async () => {
    await asUser(dm)
    const s = await snapshot(c)
    expect(s.level_history.map((h) => [h.level, new Date(h.at).getTime()])).toEqual([
      [3, new Date(levelThree).getTime()],
      [4, new Date(levelFour).getTime()],
    ])
    const purse = (level: number, ch: string) =>
      s.level_history.find((h) => h.level === level)!.purses.find((p) => p.character_id === ch)
    expect(purse(3, arin)).toEqual({ character_id: arin, gold: 200, purchases: 0 })
    expect(purse(4, arin)).toEqual({ character_id: arin, gold: 175, purchases: 1 })
    expect(purse(4, bea)).toEqual({ character_id: bea, gold: 40, purchases: 0 })
    expect(purse(4, cato)).toEqual({ character_id: cato, gold: 0, purchases: 0 })
    expect(s.level_history[0]!.purses.map((p) => p.character_id)).not.toContain(old)
  })

  it('flags the parts it truncates', async () => {
    await asSystem()
    const many = await campaign(dmB, 'Crowded')
    await asSystem()
    // Beyond the shipped 300 characters per campaign, as a raised limit would allow.
    await db.query(
      "update private.quota_limits set max_count = 400 where quota = 'characters_per_campaign'",
    )
    await db.query(
      `insert into public.characters(campaign_id, name)
       select $1, 'Extra ' || n from generate_series(1, 301) n`,
      [many],
    )
    await db.query(
      `insert into public.item_definitions(campaign_id, name, category, icon, rarity, weight_tenths, value_gp,
         description, slot_kind, properties, origin)
       select $1, 'Thing ' || n, 'gear', 'backpack', 'common', 0, n, '', 'none', '{}', 'dm'
         from generate_series(1, 2600) n`,
      [many],
    )
    await db.query(
      "update private.quota_limits set max_count = 300 where quota = 'characters_per_campaign'",
    )
    // 101 shops, and 2 x 2600 stacks of distinct definitions: past 5000 holdings.
    await db.query(
      `insert into public.shops(campaign_id, name) select $1, 'Shop ' || n from generate_series(1, 101) n`,
      [many],
    )
    await db.query(
      `insert into public.inventory_items(campaign_id, character_id, definition_id, quantity, source)
       select $1, ch.id, d.id, 1, 'dm'
         from (select id from public.characters where campaign_id = $1 order by name, id limit 2) ch
         cross join (select id from public.item_definitions where campaign_id = $1 order by id limit 2600) d`,
      [many],
    )
    await asUser(dmB)
    const s = await snapshot(many)
    expect(s.partial).toEqual(['characters', 'definitions', 'holdings', 'listings'])
    expect(s.characters).toHaveLength(300)
    expect(s.definitions).toHaveLength(2000)
    expect(s.holdings).toHaveLength(5000)
    expect(s.shops).toHaveLength(100)
    // A future date reads as now.
    const ahead = await snapshot(many, '2999-01-01T00:00:00Z')
    expect(new Date(ahead.since).getTime()).toBeLessThanOrEqual(Date.now())
  })
})

describe('RYT-208 charter', () => {
  it('creates at revision 0, replaces with a revision check and replays a request', async () => {
    await asUser(dm)
    const key = randomUUID()
    const created = await saveCharter(c, 0, charter, key)
    expect(created).toEqual({ ...charter, revision: 1 })
    expect(await saveCharter(c, 0, charter, key)).toEqual(created)
    await expect(saveCharter(c, 0, { ...charter, wealth_factor: 4 }, key)).rejects.toThrow(
      /Request mismatch/,
    )
    await expect(saveCharter(c, 0, charter)).rejects.toThrow(/Stale revision/)
    // Another account reusing the request id is a mismatch too.
    await asUser(dmB)
    await expect(saveCharter(c, 0, charter, key)).rejects.toThrow(/Forbidden/)
    await asUser(admin)
    await db.query('select public.admin_enter_campaign($1)', [c])
    await expect(saveCharter(c, 0, charter, key)).rejects.toThrow(/Request mismatch/)
    await db.query('select public.admin_exit_campaign($1)', [c])

    await asUser(dm)
    const curve = [
      { level: 5, gp: 1000 },
      { level: 1, gp: 100.5 },
    ]
    const updated = await saveCharter(c, 1, {
      ...charter,
      tolerance: 'strict',
      custom_curve: curve,
    })
    expect(updated).toEqual({
      ...charter,
      tolerance: 'strict',
      custom_curve: [
        { level: 1, gp: 100.5 },
        { level: 5, gp: 1000 },
      ],
      revision: 2,
    })
    await expect(saveCharter(c, 1, charter)).rejects.toThrow(/Stale revision/)
    expect(await saveCharter(c, 2, { ...charter, custom_curve: [] })).toMatchObject({
      custom_curve: null,
      revision: 3,
    })
    expect((await snapshot(c)).charter).toEqual({ ...charter, revision: 3 })
  })

  it('refuses values outside the charter', async () => {
    await asUser(dm)
    const curve = (n: number) => Array.from({ length: n }, (_, i) => ({ level: i + 1, gp: i }))
    for (const payload of [
      { ...charter, wealth_factor: 0.2 },
      { ...charter, wealth_factor: 8.5 },
      { ...charter, wealth_factor: 1.234 },
      { ...charter, wealth_factor: '2' },
      { ...charter, magic_factor: 3.1 },
      { ...charter, magic_factor: -0.5 },
      { ...charter, price_index: 0.4 },
      { ...charter, price_index: 3.5 },
      { ...charter, tolerance: 'wild' },
      { ...charter, rewards_per_level: 0 },
      { ...charter, rewards_per_level: 41 },
      { ...charter, rewards_per_level: 2.5 },
      { ...charter, custom_curve: curve(21) },
      { ...charter, custom_curve: [{ level: 21, gp: 5 }] },
      { ...charter, custom_curve: [{ level: 2, gp: -1 }] },
      { ...charter, custom_curve: [{ level: 2, gp: 10000001 }] },
      { ...charter, custom_curve: [{ level: 2.5, gp: 1 }] },
      {
        ...charter,
        custom_curve: [
          { level: 2, gp: 1 },
          { level: 2, gp: 3 },
        ],
      },
      { ...charter, custom_curve: [5] },
      { ...charter, custom_curve: { level: 2, gp: 1 } },
      { wealth_factor: 1 },
      [charter],
    ])
      await expect(saveCharter(c, 3, payload)).rejects.toThrow(/Invalid request/)
    await expect(saveCharter(c, 3, { ...charter, padding: 'x'.repeat(4100) })).rejects.toThrow(
      /Invalid request/,
    )
    await expect(saveCharter(c, -1, charter)).rejects.toThrow(/Invalid request/)
    await expect(saveCharter(c, null, charter)).rejects.toThrow(/Invalid request/)
    await expect(
      scalar('select public.save_economy_charter($1, 3, $2, null) result', [c, json(charter)]),
    ).rejects.toThrow(/Invalid request/)
    expect((await snapshot(c)).charter).toMatchObject({ revision: 3 })
  })
})

describe('RYT-208 acknowledgements', () => {
  it('upserts on rule and subject, replays and refuses a foreign id', async () => {
    await asUser(dm)
    const first = randomUUID()
    const key = randomUUID()
    const stored = await acknowledge(c, first, ack('M1', `shop:${first}`), key)
    expect(stored).toEqual({
      id: first,
      ...ack('M1', `shop:${first}`),
      created_at: expect.any(String),
    })
    expect(await acknowledge(c, first, ack('M1', `shop:${first}`), key)).toEqual(stored)
    await expect(
      acknowledge(c, first, ack('M1', `shop:${first}`, { note: 'other' }), key),
    ).rejects.toThrow(/Request mismatch/)
    // The same rule and subject under a new client id updates the stored one.
    const again = await acknowledge(
      c,
      randomUUID(),
      ack('M1', `shop:${first}`, { fingerprint: 'm1:resale.80', note: null }),
    )
    expect(again).toMatchObject({ id: first, fingerprint: 'm1:resale.80', note: '' })
    // An id already used for another subject, or in another campaign, collides.
    await expect(acknowledge(c, first, ack('M2', 'shop:other'))).rejects.toThrow(/Invalid request/)
    await asUser(dmB)
    const foreign = randomUUID()
    await acknowledge(cB, foreign, ack('D1', 'character:b'))
    await asUser(dm)
    await expect(acknowledge(c, foreign, ack('D1', 'character:b'))).rejects.toThrow(
      /Invalid request/,
    )
    for (const payload of [
      ack('X1', 'shop:a'),
      ack('M10', 'shop:a'),
      ack('M1', 'Shop:A'),
      ack('M1', ''),
      ack('M1', 'x'.repeat(241)),
      ack('M1', 'shop:a', { fingerprint: 'bad fingerprint' }),
      ack('M1', 'shop:a', { rules_version: 0 }),
      ack('M1', 'shop:a', { rules_version: 1.5 }),
      ack('M1', 'shop:a', { note: 'x'.repeat(301) }),
      ack('M1', 'shop:a', { note: 5 }),
      ack('M1', 'shop:a', { padding: 'x'.repeat(4100) }),
      { rule: 'M1', subject: 'shop:a' },
    ])
      await expect(acknowledge(c, randomUUID(), payload)).rejects.toThrow(/Invalid request/)
    await expect(
      scalar('select public.acknowledge_finding($1, null, $2, $3) result', [
        c,
        json(ack('M1', 'shop:a')),
        randomUUID(),
      ]),
    ).rejects.toThrow(/Invalid request/)
    expect((await snapshot(c)).acknowledgements).toEqual([
      { ...stored, fingerprint: 'm1:resale.80', note: '', created_at: expect.any(String) },
    ])
  })

  it('stops at 500 per campaign while updates still pass', async () => {
    await asSystem()
    await db.query(
      `insert into public.economy_acknowledgements(id, campaign_id, rule, subject, fingerprint, rules_version)
       select gen_random_uuid(), $1, 'H1', 'definition:' || n, 'h1', 1 from generate_series(1, 499) n`,
      [c],
    )
    await asUser(dm)
    await expect(acknowledge(c, randomUUID(), ack('C2', 'definition:new'))).rejects.toThrow(
      /Quota exceeded/,
    )
    expect(await acknowledge(c, randomUUID(), ack('H1', 'definition:7'))).toMatchObject({
      rule: 'H1',
      fingerprint: 'm1:resale.60|price.15',
    })
    await asSystem()
    await db.query(
      "delete from public.economy_acknowledgements where rule = 'H1' and campaign_id = $1",
      [c],
    )
  })

  it('revokes idempotently and never touches another campaign', async () => {
    await asUser(dm)
    const id = randomUUID()
    await acknowledge(c, id, ack('C4', `definition:${id}`))
    const key = randomUUID()
    expect(await revoke(c, id, key)).toEqual({ id, revoked: true })
    expect(await revoke(c, id, key)).toEqual({ id, revoked: true })
    expect(await revoke(c, id)).toEqual({ id, revoked: true })
    await expect(revoke(c, randomUUID(), key)).rejects.toThrow(/Request mismatch/)
    expect((await snapshot(c)).acknowledgements.map((a) => a.id)).not.toContain(id)
    await asUser(dmB)
    const foreign = (await snapshot(cB)).acknowledgements[0]!.id as string
    await asUser(dm)
    expect(await revoke(c, foreign)).toEqual({ id: foreign, revoked: true })
    await asUser(dmB)
    expect((await snapshot(cB)).acknowledgements.map((a) => a.id)).toContain(foreign)
    await expect(
      scalar('select public.revoke_acknowledgement($1, $2, null) result', [cB, foreign]),
    ).rejects.toThrow(/Invalid request/)
  })
})

describe('RYT-208 parity with the app', () => {
  it('computes purchase and resale prices to the cent like src/shared/lib/pricing.ts', async () => {
    await asSystem()
    const bases = [0, 0.01, 0.99, 1.13, 99.99, 1234.55]
    const percents = [-100, -50, -1, 0, 1, 50, 100]
    const cases = bases.flatMap((base) => percents.map((percent) => ({ base, percent })))
    const rows = (
      await db.query<{ base: number; percent: number; purchase: number; resale: number }>(
        `select x.base::float8 base, x.percent,
            private.modified_price(x.base, x.percent)::float8 purchase,
            greatest(0, private.resale_round(x.base * x.percent / 100.0))::float8 resale
           from jsonb_to_recordset($1) x(base numeric, percent integer)`,
        [json(cases)],
      )
    ).rows
    expect(rows).toHaveLength(cases.length)
    for (const row of rows) {
      expect({ ...row, purchase: Math.round(row.purchase * 100) }).toEqual({
        ...row,
        purchase: Math.round(modifiedPrice(row.base, row.percent) * 100),
      })
      expect({ ...row, resale: Math.round(row.resale * 100) }).toEqual({
        ...row,
        resale: Math.round(resalePrice(row.base, row.percent) * 100),
      })
    }
    // One real quote: the Market buys a Longsword back at 60 % of its own listing price.
    const quote = await scalar<number>(
      `select private.resale_price(s.id, l.definition_id)::float8 result
         from public.shops s join public.shop_listings l on l.shop_id = s.id
        where s.campaign_id = $1 and s.name = 'Market' and l.price = 15`,
      [c],
    )
    expect(quote).toBe(resalePrice(15, 60))
    expect(quote).toBe(9)
  })

  it('names pack items with the same basic_key and price as the app catalogue', async () => {
    const d = await campaign(dm, 'Pack parity')
    await asSystem()
    const srd = await scalar<string>(
      "select id result from public.content_packs where slug = 'srd-5-2-1'",
    )
    const basics = await pack('rytta-basics', 'Rytta basics', [
      entry('rope', { key: 'rope', category: 'gear', costCp: 120 }),
      entry('torch', { key: 'torch', category: 'gear', costCp: 1 }),
      entry('field-rations', { category: 'consumable', costCp: 50, properties: { rations: 1 } }),
    ])
    const home = await pack('homebrew', 'Homebrew', [
      entry('moon-blade', { key: 'moonBlade', category: 'weapon', rarity: 'rare', costCp: 0 }),
      entry('longsword', { key: 'longsword', category: 'weapon', costCp: 999 }),
      entry('secret', { category: 'gear', costCp: 10 }),
      entry('broken', { key: 'Bad-Key', category: 'gear', costCp: 10 }),
      entry('nameless', { category: 'gear', costCp: 10 }, ''),
      entry('odd-lot', {
        category: 'ammo',
        costCp: 10,
        pack: { quantity: 1, weightLb: 1, costCp: 5 },
      }),
    ])
    const offOnly = await pack('unused', 'Unused', [
      entry('ghost', { category: 'gear', costCp: 10 }),
    ])
    // A legacy key two packs give: the SRD, first in the campaign's order, wins it.
    await db.query(
      `insert into public.content_entry_versions(pack_id, kind, key, version, name_en, name_es, data)
       values ($1, 'item', 'rope', 1, 'Rope', 'Cuerda', $2)`,
      [srd, json(entry('rope', { key: 'rope', category: 'gear', costCp: 100 }).data)],
    )
    for (const p of [srd, basics, home]) await enable(d, p)
    await enable(d, offOnly)
    await db.query(
      'update public.campaign_content set enabled = false where campaign_id = $1 and pack_id = $2',
      [d, offOnly],
    )
    await db.query(
      `insert into public.campaign_content_hidden(campaign_id, pack_id, category, kind, key)
       values ($1, $2, 'items', 'item', 'secret')`,
      [d, home],
    )

    // The app's own catalogue, built from the RPCs the storeroom reads.
    await asUser(dm)
    const packs = await scalar<{ id: string; version: number }[]>(
      'select public.get_campaign_item_packs($1) result',
      [d],
    )
    const parts = []
    for (const p of packs.filter((x) => (x as unknown as { enabled: boolean }).enabled)) {
      const { entries } = await scalar<{ entries: unknown[] }>(
        'select public.get_campaign_item_pack($1, $2, $3) result',
        [d, p.id, p.version],
      )
      parts.push({ pack: p, entries })
    }
    const catalogue = buildItemCatalogue(parts).items
    await asSystem()
    const sql = (
      await db.query<{
        key: string
        category: string
        cost_cp: number
        lot_quantity: number | null
        lot_cp: number | null
      }>(
        `select key, category, cost_cp::int, lot_quantity, lot_cp::int
           from private.economy_pack_prices($1) order by key`,
        [d],
      )
    ).rows
    expect(sql.map((r) => r.key)).toEqual(catalogue.map((i) => i.key).sort())
    for (const item of catalogue)
      expect(sql.find((r) => r.key === item.key)).toEqual({
        key: item.key,
        category: item.category,
        cost_cp: item.costCp,
        lot_quantity: item.pack?.quantity ?? null,
        lot_cp: item.pack?.costCp ?? null,
      })
    const ref = await scalar<string>('select private.content_pack_ref($1) result', [home])
    const basicsRef = await scalar<string>('select private.content_pack_ref($1) result', [basics])
    const homePack = { srd: false, ref, slug: 'homebrew' }
    const keys = sql.map((r) => r.key)
    for (const expected of [
      itemReference({ srd: true, ref: 'x', slug: 'srd-5-2-1' }, 'plate-armor', 'plateArmor'),
      itemReference({ srd: true, ref: 'x', slug: 'srd-5-2-1' }, 'flame-tongue'),
      itemReference({ srd: false, ref: 'x', slug: 'rytta-basics' }, 'rope', 'rope'),
      itemReference({ srd: false, ref: basicsRef, slug: 'rytta-basics' }, 'field-rations'),
      itemReference(homePack, 'moon-blade', 'moonBlade'),
    ])
      expect(keys).toContain(expected)
    expect(keys).not.toContain(itemReference(homePack, 'secret'))
    expect(keys).not.toContain('ghost')
    expect(sql.find((r) => r.key === 'rope')).toMatchObject({ cost_cp: 100 })
    expect(sql.find((r) => r.key === 'longsword')).toMatchObject({ cost_cp: 1500 })
    expect(sql.find((r) => r.key === `${ref}--longsword`)).toMatchObject({ cost_cp: 999 })
  })
})
