import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-254: the observers that write player news. Each kind writes exactly one row for the right
// recipient with whitelisted fields; idempotent replays write nothing; undo strikes; re-hiding
// removes; the actor never notifies themselves.
const migration = '20270216120000_player_news.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type Raw = {
  id: string
  user_id: string
  character_id: string | null
  kind: string
  module: string
  subject_id: string | null
  actor_id: string | null
  payload: Json
  seen: boolean
  undone: boolean
}
type View = Json & {
  id: string
  kind: string
  subject_id: string | null
  payload: Json
  subject: Json | null
  undone: boolean
  card_pending: boolean
}

const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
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

let dm: string, pa: string, pb: string
let c: string, arin: string, bea: string, potion: string

/** Rows of a recipient in the campaign, oldest first, read as the owner (no RPC involved). */
async function raw(who: string, camp = c, s = 'private'): Promise<Raw[]> {
  await asSystem()
  return (
    await db.query<Raw>(
      `select id, user_id, character_id, kind, module, subject_id, actor_id, payload,
          seen_at is not null seen, undone_at is not null undone
         from ${s}.player_news where user_id = $1 and campaign_id = $2 order by created_at, id`,
      [who, camp],
    )
  ).rows
}
async function signals(who: string, camp = c, s = 'public') {
  await asSystem()
  return scalar<number>(
    `select count(*)::int result from ${s}.news_signals where user_id = $1 and campaign_id = $2`,
    [who, camp],
  )
}
async function tray(who: string, camp = c, s = 'public') {
  await asUser(who)
  return (await scalar<{ rows: View[] }>(`select ${s}.list_my_news($1) result`, [camp])).rows
}
/** Runs an action and returns the new rows of each named recipient. */
async function observe(who: string[], action: () => Promise<unknown>, camp = c) {
  const before = new Map<string, Set<string>>()
  for (const w of who) before.set(w, new Set((await raw(w, camp)).map((r) => r.id)))
  await action()
  const after = new Map<string, Raw[]>()
  for (const w of who)
    after.set(
      w,
      (await raw(w, camp)).filter((r) => !before.get(w)!.has(r.id)),
    )
  return after
}
const definitionRevision = async (id: string) => {
  await asSystem()
  return scalar<number>('select revision::int result from public.item_definitions where id = $1', [
    id,
  ])
}
const shopRevision = async (id: string) => {
  await asSystem()
  return scalar<number>('select revision::int result from public.shops where id = $1', [id])
}
async function saveQuest(id: string, revision: number | null, payload: Json) {
  await asUser(dm)
  return scalar<Json & { revision: number }>('select public.save_quest($1, $2, $3, $4) result', [
    c,
    id,
    revision,
    json({ summary: '', status: 'active', note: 'secret plan', objectives: [], ...payload }),
  ])
}
const person = (payload: Json = {}) => ({
  name: 'Someone',
  aliases: [],
  role: '',
  faction: '',
  place: '',
  played_by: '',
  shape: 'circle',
  size: 2,
  first_episode: null,
  dm_only: false,
  ...payload,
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
  for (const file of files.filter((f) => f < migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  await db.exec(relaxQuotasSql)
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of files.filter((f) => f >= migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  // Production's release gate opens before any data, as at release (PRE opened on apply).
  await db.exec('update private.news_settings set visible_from = now()')

  dm = await user('dm')
  pa = await user('pa')
  pb = await user('pb')
  await asUser(dm)
  await db.query("select public.set_my_username('Koka')")
  c = await scalar<string>("select public.create_campaign('News town') result")
  await db.query('select public.set_campaign_modules($1, $2)', [
    c,
    ['party', 'inventory', 'shops', 'quests', 'chronicles'],
  ])
  arin = await scalar<string>("select public.create_character($1, 'Arin') result", [c])
  bea = await scalar<string>("select public.create_character($1, 'Bea') result", [c])
  for (const [ch, who] of [
    [arin, pa],
    [bea, pb],
  ] as const) {
    await asUser(dm)
    const invitation = await scalar<string>(
      'select public.invite_character_player($1, $2, $3) result',
      [c, ch, emails.get(who)],
    )
    await asUser(who)
    await db.query('select public.respond_campaign_invitation($1, true)', [invitation])
  }
  await asUser(dm)
  potion = (
    await scalar<{ id: string }>('select public.save_item_definition($1,null,null,$2,$3) result', [
      c,
      json({ name: 'Potion', category: 'consumable', value_gp: 10, weight_tenths: 1 }),
      randomUUID(),
    ])
  ).id
  // Hit points so the group can rest; written as the owner, so no news.
  await asSystem()
  await db.query('update public.character_vitals set current_hp = 10 where campaign_id = $1', [c])
}, 300000)
afterAll(() => db.close())

describe('gold', () => {
  it('award, charge and a sheet edit with a reason: one row each for the recipient only', async () => {
    const award = randomUUID()
    const got = await observe([pa, pb, dm], async () => {
      await asUser(dm)
      await db.query('select public.award_gold($1, $2, $3)', [
        c,
        json({
          split: 'each',
          lines: [{ character_id: arin, amount: 50 }],
          reason: 'Recompensa del alcalde',
        }),
        award,
      ])
    })
    expect(got.get(pb)).toEqual([])
    expect(got.get(dm)).toEqual([])
    expect(got.get(pa)).toEqual([
      expect.objectContaining({
        kind: 'gold_changed',
        module: 'inventory',
        character_id: arin,
        subject_id: award,
        actor_id: dm,
        payload: {
          delta: 50,
          balance_after: 50,
          reason: 'Recompensa del alcalde',
          movement: 'award',
          group_id: award,
        },
      }),
    ])
    // A replay of the same request writes nothing and signals nothing.
    const sent = await signals(pa)
    const replay = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.award_gold($1, $2, $3)', [
        c,
        json({
          split: 'each',
          lines: [{ character_id: arin, amount: 50 }],
          reason: 'Recompensa del alcalde',
        }),
        award,
      ])
    })
    expect(replay.get(pa)).toEqual([])
    expect(await signals(pa)).toBe(sent)

    const charged = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.charge_gold($1, $2, $3)', [
        c,
        json({ lines: [{ character_id: arin, amount: 5 }], reason: 'Fianza' }),
        randomUUID(),
      ])
    })
    expect(charged.get(pa)!.map((r) => [r.kind, r.payload.delta, r.payload.reason])).toEqual([
      ['gold_changed', -5, 'Fianza'],
    ])

    await asSystem()
    const rev = await scalar<number>(
      'select revision::int result from public.character_resources where character_id = $1',
      [arin],
    )
    const manual = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.set_character_resources($1,$2,$3,60,0,0,0,$4,$5)', [
        c,
        arin,
        rev,
        randomUUID(),
        'Corrección',
      ])
    })
    expect(manual.get(pa)!.map((r) => [r.kind, r.payload])).toEqual([
      ['gold_changed', { delta: 15, balance_after: 60, reason: 'Corrección', movement: 'manual' }],
    ])
  })

  it('undo strikes the row and writes no new one', async () => {
    const group = randomUUID()
    await asUser(dm)
    await db.query('select public.award_gold($1, $2, $3)', [
      c,
      json({ split: 'each', lines: [{ character_id: arin, amount: 7 }], reason: 'Propina' }),
      group,
    ])
    const undone = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.undo_gold($1, $2, $3)', [c, group, randomUUID()])
    })
    expect(undone.get(pa)).toEqual([])
    const row = (await raw(pa)).find((r) => r.subject_id === group)!
    expect(row.undone).toBe(true)
    const view = (await tray(pa)).find((r) => r.id === row.id)!
    expect(view).toMatchObject({ undone: true, subject_id: arin })
  })
})

describe('items', () => {
  it('a grant by the DM: one row; a replay none; the Player own grant none; undo strikes', async () => {
    const request = randomUUID()
    const got = await observe([pa, pb], async () => {
      await asUser(dm)
      await db.query('select public.grant_item($1,$2,$3,2,$4)', [c, arin, potion, request])
    })
    expect(got.get(pb)).toEqual([])
    const [row] = got.get(pa)!
    expect(row).toMatchObject({ kind: 'item_received', character_id: arin, actor_id: dm })
    const items = row!.payload.items as Json[]
    expect(items).toEqual([
      {
        event_id: expect.any(String),
        item_id: expect.any(String),
        definition_id: potion,
        name: 'Potion',
        quantity: 2,
      },
    ])
    const view = (await tray(pa)).find((r) => r.id === row!.id)!
    expect(view).toMatchObject({
      subject_id: items[0]!.item_id,
      subject: { title: 'Potion' },
      card_pending: true,
      actor_name: 'Koka',
      actor_role: 'dm',
      character_name: 'Arin',
    })
    const replay = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.grant_item($1,$2,$3,2,$4)', [c, arin, potion, request])
    })
    expect(replay.get(pa)).toEqual([])
    // Undoing the grant strikes the row; no new one.
    const undo = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.undo_inventory_event($1,$2,$3)', [
        c,
        items[0]!.event_id,
        randomUUID(),
      ])
    })
    expect(undo.get(pa)).toEqual([])
    const struck = (await raw(pa)).find((r) => r.id === row!.id)!
    expect(struck.undone).toBe(true)
    expect((struck.payload.items as Json[])[0]).toMatchObject({ undone: true })
  })

  it('a removal by the DM is item_removed', async () => {
    await asUser(dm)
    const granted = await scalar<{ item_id: string; revision: number }>(
      'select public.grant_item($1,$2,$3,3,$4) result',
      [c, arin, potion, randomUUID()],
    )
    const got = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.remove_item($1,$2,$3,1,$4)', [
        c,
        granted.item_id,
        granted.revision,
        randomUUID(),
      ])
    })
    expect(got.get(pa)!.map((r) => [r.kind, (r.payload.items as Json[])[0]!.quantity])).toEqual([
      ['item_removed', -1],
    ])
  })

  it('loot with gold to two Players: one row each with items and gold, one signal each', async () => {
    const revision = await definitionRevision(potion)
    const request = randomUUID()
    const before = { a: await signals(pa), b: await signals(pb) }
    const loot = () =>
      db.query('select public.distribute_loot($1,$2,$3,$4,$5)', [
        c,
        json([
          { character_id: arin, definition_id: potion, quantity: 1, revision },
          { character_id: bea, definition_id: potion, quantity: 2, revision },
        ]),
        'Secret batch name',
        request,
        json({
          lines: [
            { character_id: arin, amount: 10 },
            { character_id: bea, amount: 20 },
          ],
          reason: 'Botín del dragón',
        }),
      ])
    const got = await observe([pa, pb], async () => {
      await asUser(dm)
      await loot()
    })
    for (const [who, qty, gold] of [
      [pa, 1, 10],
      [pb, 2, 20],
    ] as const) {
      const rows = got.get(who)!
      expect(rows).toHaveLength(1)
      expect(rows[0]!.kind).toBe('item_received')
      expect((rows[0]!.payload.items as Json[])[0]).toMatchObject({ quantity: qty, name: 'Potion' })
      expect(rows[0]!.payload.gold).toMatchObject({
        delta: gold,
        reason: 'Botín del dragón',
        group_id: request,
      })
      expect(JSON.stringify(rows[0]!.payload)).not.toContain('Secret batch name')
    }
    expect(await signals(pa)).toBe(before.a + 1)
    expect(await signals(pb)).toBe(before.b + 1)
    // Arin's reason and amounts never appear in Bea's rows.
    expect(JSON.stringify((await raw(pb)).map((r) => r.payload))).not.toContain('"delta":10')

    const replay = await observe([pa, pb], async () => {
      await asUser(dm)
      await loot()
    })
    expect(replay.get(pa)).toEqual([])
    expect(replay.get(pb)).toEqual([])

    // Undoing the gold part marks the gold only; the items keep the row alive.
    await asUser(dm)
    await db.query('select public.undo_gold($1, $2, $3)', [c, request, randomUUID()])
    const row = (await raw(pa)).find((r) => r.id === got.get(pa)![0]!.id)!
    expect(row.payload.gold).toMatchObject({ undone: true })
    expect(row.undone).toBe(false)
  })

  it('a starting kit claimed in one transaction writes nothing', async () => {
    // claim_starting_kit inserts the kit, grants units and stamps kit_id on the events afterwards.
    const kit = randomUUID()
    const got = await observe([pa], async () => {
      await asSystem()
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [dm])
      await db.exec('begin')
      await db.query(
        `insert into public.starting_kits (id, campaign_id, character_id, owner_id, choice, granted_by)
           values ($1, $2, $3, $4, '{}', $5)`,
        [kit, c, arin, pa, dm],
      )
      const granted = await scalar<{ event_id: string }>(
        "select private.grant_units($1, $2, $3, 1, 'player', $4) result",
        [c, arin, potion, randomUUID()],
      )
      await db.query('update public.inventory_events set kit_id = $1 where id = $2', [
        kit,
        granted.event_id,
      ])
      await db.exec('commit')
    })
    expect(got.get(pa)).toEqual([])

    const undone = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.undo_starting_kit($1, $2, $3)', [c, arin, randomUUID()])
    })
    expect(undone.get(pa)!.map((r) => [r.kind, r.subject_id, r.payload])).toEqual([
      ['kit_undone', kit, { items_back: 1, gold_back: 0 }],
    ])
  })

  it('no actor, no news: a system insert writes nothing', async () => {
    const got = await observe([pa], async () => {
      await asSystem()
      await db.query(
        `insert into public.inventory_events(campaign_id, character_id, item_id, kind, quantity_delta,
            after_value, request_id)
          select campaign_id, character_id, id, 'grant', 1, '{}'::jsonb, gen_random_uuid()
            from public.inventory_items where character_id = $1 limit 1`,
        [arin],
      )
    })
    expect(got.get(pa)).toEqual([])
  })
})

describe('proposals, orders and trades', () => {
  it('a proposal decision is one proposal_decided row, not also an item_received', async () => {
    await asUser(pa)
    const proposed = await scalar<{ id: string }>(
      'select public.propose_item($1,$2,$3,1,$4) result',
      [c, arin, json({ name: 'Linterna sorda', category: 'gear' }), randomUUID()],
    )
    expect(await raw(dm)).toEqual([])
    await asSystem()
    const revision = await scalar<number>(
      'select revision::int result from public.item_proposals where id = $1',
      [proposed.id],
    )
    const request = randomUUID()
    const decide = () =>
      db.query('select public.resolve_item_proposal($1,$2,$3,null,null,1,$4,$5,$6)', [
        c,
        proposed.id,
        'accept',
        'Buena idea',
        revision,
        request,
      ])
    const got = await observe([pa], async () => {
      await asUser(dm)
      await decide()
    })
    expect(got.get(pa)!.map((r) => [r.kind, r.subject_id, r.payload])).toEqual([
      [
        'proposal_decided',
        proposed.id,
        {
          status: 'accepted',
          proposal_kind: 'new',
          item_name: 'Linterna sorda',
          definition_id: expect.any(String),
          dm_note: 'Buena idea',
        },
      ],
    ])
    const replay = await observe([pa], async () => {
      await asUser(dm)
      await decide()
    })
    expect(replay.get(pa)).toEqual([])
  })

  it('an approval shop: approve, counter, reject and revert notify; the Player own cancel does not', async () => {
    await asUser(dm)
    const guild = await scalar<string>('select public.save_shop($1,null,null,$2,$3) result', [
      c,
      json({ name: 'Gremio', visibility: 'party', mode: 'approval', resale_percent: 0 }),
      randomUUID(),
    ])
    const listing = await scalar<string>(
      'select public.save_listing($1,$2,null,null,$3,$4) result',
      [c, guild, json({ definition_id: potion, price: 1 }), randomUUID()],
    )
    await asSystem()
    await db.query('update public.character_resources set gold = gold where character_id = $1', [
      arin,
    ])
    const order = async () => {
      await asUser(pa)
      return (
        await scalar<{ order_id: string }>('select public.checkout($1,$2,$3,$4,$5,$6) result', [
          c,
          guild,
          arin,
          json([{ listing_id: listing, quantity: 1 }]),
          '',
          randomUUID(),
        ])
      ).order_id
    }
    const respond = (o: string, decision: string, request = randomUUID()) =>
      db.query('select public.respond_order($1,$2,$3,null,$4,$5)', [
        c,
        o,
        decision,
        'Vale',
        request,
      ])

    const first = await order()
    expect((await raw(dm)).length).toBe(0)
    const request = randomUUID()
    const approved = await observe([pa], async () => {
      await asUser(dm)
      await respond(first, 'approve', request)
    })
    expect(approved.get(pa)!.map((r) => [r.kind, r.subject_id, r.payload])).toEqual([
      [
        'order_decided',
        first,
        {
          status: 'completed',
          order_kind: 'purchase',
          shop_name: 'Gremio',
          total: 1,
          refunded: 0,
          dm_note: 'Vale',
        },
      ],
    ])
    const replay = await observe([pa], async () => {
      await asUser(dm)
      await respond(first, 'approve', request)
    })
    expect(replay.get(pa)).toEqual([])
    const reverted = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.revert_order($1,$2,$3,$4)', [c, first, '', randomUUID()])
    })
    expect(reverted.get(pa)!.map((r) => [r.kind, r.payload.status, r.payload.refunded])).toEqual([
      ['order_decided', 'reverted', 1],
    ])

    const second = await order()
    const rejected = await observe([pa], async () => {
      await asUser(dm)
      await respond(second, 'reject')
    })
    expect(rejected.get(pa)!.map((r) => r.payload.status)).toEqual(['rejected'])

    const third = await order()
    const cancelled = await observe([pa], async () => {
      await asUser(pa)
      await db.query('select public.cancel_order($1,$2)', [c, third])
    })
    expect(cancelled.get(pa)).toEqual([])
  })

  it('trades: the invitation reaches the partner; the ending reaches the other side only', async () => {
    const invite = randomUUID()
    const invited = await observe([pa, pb], async () => {
      await asUser(pa)
      await db.query('select public.invite_trade($1,$2,$3,$4)', [c, arin, bea, invite])
    })
    expect(invited.get(pa)).toEqual([])
    const [inv] = invited.get(pb)!
    expect(inv).toMatchObject({ kind: 'trade_invited', character_id: bea, actor_id: pa })
    expect(inv!.payload).toEqual({ trade_id: inv!.subject_id, partner_name: 'Arin' })
    const replay = await observe([pb], async () => {
      await asUser(pa)
      await db.query('select public.invite_trade($1,$2,$3,$4)', [c, arin, bea, invite])
    })
    expect(replay.get(pb)).toEqual([])
    const trade = inv!.subject_id!

    await asUser(pb)
    await db.query('select public.respond_trade_invite($1,$2,true,$3)', [c, trade, randomUUID()])
    const rev = async () => {
      await asSystem()
      return scalar<number>('select revision::int result from public.trades where id = $1', [trade])
    }
    const offered = await rev()
    await asUser(pa)
    await db.query('select public.set_trade_offer($1,$2,$3,$4,$5,$6,$7)', [
      c,
      trade,
      arin,
      offered,
      '[]',
      2,
      randomUUID(),
    ])
    const r = await rev()
    await asUser(pb)
    await db.query('select public.confirm_trade($1,$2,$3,$4,$5)', [c, trade, bea, r, randomUUID()])
    const done = await observe([pa, pb], async () => {
      await asUser(pa)
      await db.query('select public.confirm_trade($1,$2,$3,$4,$5)', [
        c,
        trade,
        arin,
        r,
        randomUUID(),
      ])
    })
    expect(done.get(pa)).toEqual([])
    expect(done.get(pb)!.map((x) => [x.kind, x.payload])).toEqual([
      [
        'trade_ended',
        {
          status: 'completed',
          trade_id: trade,
          partner_name: 'Arin',
          got: [],
          gold_in: 2,
          gold_out: 0,
        },
      ],
    ])

    // A declined invitation reaches the one who invited.
    await asUser(pa)
    const second = await scalar<{ trade_id: string }>(
      'select public.invite_trade($1,$2,$3,$4) result',
      [c, arin, bea, randomUUID()],
    )
    const declined = await observe([pa, pb], async () => {
      await asUser(pb)
      await db.query('select public.respond_trade_invite($1,$2,false,$3)', [
        c,
        second.trade_id,
        randomUUID(),
      ])
    })
    expect(declined.get(pb)).toEqual([])
    expect(declined.get(pa)!.map((x) => [x.kind, x.payload.status])).toEqual([
      ['trade_ended', 'declined'],
    ])
  })
})

describe('party', () => {
  it('a rest the DM resolves reaches every Player; one finished by a vote skips the voter', async () => {
    const rest = randomUUID()
    await asUser(dm)
    await db.query("select public.request_rest($1, 'short', $2)", [c, rest])
    const resolved = await observe([pa, pb, dm], async () => {
      await asUser(dm)
      await db.query('select public.resolve_rest_now($1, $2)', [c, rest])
    })
    for (const [who, ch] of [
      [pa, arin],
      [pb, bea],
    ] as const)
      expect(
        resolved.get(who)!.map((r) => [r.kind, r.character_id, r.subject_id, r.payload]),
      ).toEqual([['rest_resolved', ch, rest, { rest_kind: 'short', status: 'done' }]])
    expect(resolved.get(dm)).toEqual([])

    const long = randomUUID()
    await asUser(pa)
    await db.query("select public.request_rest($1, 'long', $2)", [c, long])
    const voted = await observe([pa, pb], async () => {
      await asUser(pb)
      await db.query("select public.vote_rest($1, $2, $3, 'yes', 0, null)", [c, long, bea])
    })
    expect(voted.get(pb)).toEqual([])
    expect(voted.get(pa)!.map((r) => [r.kind, r.payload])).toEqual([
      ['rest_resolved', { rest_kind: 'long', status: 'done' }],
    ])
  })

  it('a raised party level reaches Players below it; lowering it writes nothing', async () => {
    const request = randomUUID()
    const raised = await observe([pa, pb], async () => {
      await asUser(dm)
      await db.query('select public.set_party_level($1, 3, $2)', [c, request])
    })
    expect(raised.get(pa)!.map((r) => [r.kind, r.module, r.character_id, r.payload])).toEqual([
      ['level_available', 'party', arin, { level: 3 }],
    ])
    expect(raised.get(pb)).toHaveLength(1)
    const replay = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.set_party_level($1, 3, $2)', [c, request])
    })
    expect(replay.get(pa)).toEqual([])
    const lowered = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.set_party_level($1, 2, $2)', [c, randomUUID()])
    })
    expect(lowered.get(pa)).toEqual([])
    // Raised again while the row is unseen: the same row now says level 4.
    const again = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.set_party_level($1, 4, $2)', [c, randomUUID()])
    })
    expect(again.get(pa)).toEqual([])
    expect(
      (await raw(pa)).filter((r) => r.kind === 'level_available').map((r) => r.payload),
    ).toEqual([{ level: 4 }])
  })
})

describe('quests', () => {
  it('a hidden quest writes nothing; publishing writes one row per Player; changes fold while unseen', async () => {
    const quest = randomUUID()
    const hidden = await observe([pa, pb], () =>
      saveQuest(quest, null, { title: 'El faro', published: false }),
    )
    expect(hidden.get(pa)).toEqual([])
    const published = await observe([pa, pb], () =>
      saveQuest(quest, 1, { title: 'El faro', published: true }),
    )
    for (const who of [pa, pb])
      expect(
        published.get(who)!.map((r) => [r.kind, r.character_id, r.subject_id, r.payload]),
      ).toEqual([['quest_revealed', null, quest, {}]])
    const view = (await tray(pa)).find((r) => r.subject_id === quest)!
    expect(view.subject).toEqual({ title: 'El faro' })
    expect(JSON.stringify(view)).not.toContain('secret plan')

    // A change while unseen folds into the same row.
    const folded = await observe([pa], () =>
      saveQuest(quest, 2, { title: 'El faro', summary: 'Nadie enciende la luz', published: true }),
    )
    expect(folded.get(pa)).toEqual([])
    // After A has seen it, the next change is a new row for A, still folded for B.
    await asUser(pa)
    await db.query('select public.mark_news_seen($1, now())', [c])
    const changed = await observe([pa, pb], () =>
      saveQuest(quest, 3, { title: 'El faro', summary: 'La luz vuelve', published: true }),
    )
    expect(changed.get(pa)!.map((r) => r.kind)).toEqual(['quest_changed'])
    expect(changed.get(pb)).toEqual([])
    // Reordering touches position only.
    const reordered = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.reorder_quests($1, $2)', [c, [quest]])
    })
    expect(reordered.get(pa)).toEqual([])
    // Hidden again: its rows go and stop showing.
    await saveQuest(quest, 4, { title: 'El faro', published: false })
    expect((await raw(pa)).filter((r) => r.subject_id === quest)).toEqual([])
    expect((await tray(pb)).filter((r) => r.subject_id === quest)).toEqual([])
    // Published again and deleted: the rows go with it.
    await saveQuest(quest, 5, { title: 'El faro', published: true })
    expect((await raw(pa)).filter((r) => r.subject_id === quest)).toHaveLength(1)
    await asUser(dm)
    await db.query('select public.delete_quest($1, $2, 6)', [c, quest])
    expect((await raw(pa)).filter((r) => r.subject_id === quest)).toEqual([])
  })

  it('a re-hidden quest stops showing even when its row is still there', async () => {
    const quest = randomUUID()
    await saveQuest(quest, null, { title: 'Secreto', published: true })
    const row = (await raw(pa)).find((r) => r.subject_id === quest)!
    await asSystem()
    await db.query('update public.quests set published = false where id = $1', [quest])
    // The system update hides its rows too; put one back to prove the read filter alone.
    await db.query(
      `insert into private.player_news (campaign_id, user_id, kind, module, subject_id, payload)
         values ($1, $2, 'quest_revealed', 'quests', $3, '{}')`,
      [c, pa, quest],
    )
    expect(row).toBeDefined()
    expect(
      (await tray(pa)).filter(
        (r) => r.kind.startsWith('quest') && r.payload && r.subject_id === quest,
      ),
    ).toEqual([])
  })
})

describe('shops', () => {
  it('hidden to party opens for each Player; selected only for the chosen; hiding removes', async () => {
    await asUser(dm)
    const shop = await scalar<string>('select public.save_shop($1,null,null,$2,$3) result', [
      c,
      json({ name: 'La forja', visibility: 'hidden', mode: 'auto', resale_percent: 50 }),
      randomUUID(),
    ])
    expect((await raw(pa)).filter((r) => r.subject_id === shop)).toEqual([])
    const saveShop = async (definition: Json, request = randomUUID()) => {
      const revision = await shopRevision(shop)
      await asUser(dm)
      await db.query('select public.save_shop($1,$2,$3,$4,$5)', [
        c,
        shop,
        revision,
        json({ name: 'La forja', mode: 'auto', resale_percent: 50, ...definition }),
        request,
      ])
    }
    const request = randomUUID()
    const opened = await observe([pa, pb], () => saveShop({ visibility: 'party' }, request))
    expect(opened.get(pa)!.map((r) => [r.kind, r.character_id, r.subject_id])).toEqual([
      ['shop_opened', arin, shop],
    ])
    expect(opened.get(pb)!.map((r) => r.character_id)).toEqual([bea])
    expect((await tray(pa)).find((r) => r.subject_id === shop)!.subject).toMatchObject({
      title: 'La forja',
    })
    // The same request again is a replay: the revision no longer matters, nothing is written.
    const replay = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.save_shop($1,$2,0,$3,$4)', [
        c,
        shop,
        json({ name: 'La forja', visibility: 'party', mode: 'auto', resale_percent: 50 }),
        request,
      ])
    })
    expect(replay.get(pa)).toEqual([])

    // Selected for Arin only: Bea's row goes, Arin keeps hers and gets no second one.
    const selected = await observe([pa, pb], () =>
      saveShop({ visibility: 'selected', access: [arin] }),
    )
    expect(selected.get(pa)).toEqual([])
    // Bea's row stays stored but no longer reads, nor counts.
    expect((await tray(pb)).filter((r) => r.subject_id === shop)).toEqual([])
    await asUser(pb)
    const unseen = await scalar<number>('select unseen result from public.news_summary($1)', [c])
    expect((await tray(pb)).filter((r) => !r.seen && !r.undone)).toHaveLength(unseen)
    expect((await raw(pa)).filter((r) => r.subject_id === shop)).toHaveLength(1)

    await saveShop({ visibility: 'hidden' })
    expect((await raw(pa)).filter((r) => r.subject_id === shop)).toEqual([])

    // A hidden shop shown as selected for Bea: Bea only.
    const chosen = await observe([pa, pb], () =>
      saveShop({ visibility: 'selected', access: [bea] }),
    )
    expect(chosen.get(pa)).toEqual([])
    expect(chosen.get(pb)!.map((r) => [r.kind, r.character_id])).toEqual([['shop_opened', bea]])
    await asUser(dm)
    await db.query('select public.archive_shop($1, $2)', [c, shop])
    expect((await raw(pb)).filter((r) => r.subject_id === shop)).toEqual([])
  })
})

describe('chronicles', () => {
  it('a person the DM makes visible reaches every Player; DM-only again takes it off', async () => {
    const ana = randomUUID()
    const secret = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.save_chronicle_person($1, $2, null, $3)', [
        c,
        ana,
        json(person({ name: 'Ana', dm_only: true })),
      ])
    })
    expect(secret.get(pa)).toEqual([])
    const shown = await observe([pa, pb], async () => {
      await asUser(dm)
      await db.query('select public.save_chronicle_person($1, $2, 1, $3)', [
        c,
        ana,
        json(person({ name: 'Ana', dm_only: false })),
      ])
    })
    for (const who of [pa, pb])
      expect(shown.get(who)!.map((r) => [r.kind, r.module, r.payload])).toEqual([
        ['chronicle_revealed', 'chronicles', { subjects: [{ type: 'person', id: ana }] }],
      ])
    const view = (await tray(pa)).find((r) => r.kind === 'chronicle_revealed')!
    expect(view).toMatchObject({ subject_id: ana, subject: { title: 'Ana' } })

    await asUser(dm)
    await db.query('select public.save_chronicle_person($1, $2, 2, $3)', [
      c,
      ana,
      json(person({ name: 'Ana', dm_only: true })),
    ])
    expect((await raw(pa)).filter((r) => r.kind === 'chronicle_revealed')).toEqual([])
  })

  it('a batch of two people folds into one row per Player; a Player-written person writes none', async () => {
    const [bo, cy] = [randomUUID(), randomUUID()]
    const got = await observe([pa, pb], async () => {
      await asUser(dm)
      await db.query('select public.apply_chronicle_batch($1, $2)', [
        c,
        json([
          {
            element: 'person',
            action: 'save',
            id: bo,
            revision: null,
            payload: person({ name: 'Bo' }),
          },
          {
            element: 'person',
            action: 'save',
            id: cy,
            revision: null,
            payload: person({ name: 'Cy' }),
          },
        ]),
      ])
    })
    for (const who of [pa, pb]) {
      expect(got.get(who)).toHaveLength(1)
      expect(got.get(who)![0]!.payload).toEqual({
        subjects: [
          { type: 'person', id: bo },
          { type: 'person', id: cy },
        ],
      })
    }
    const byPlayer = await observe([pb], async () => {
      await asUser(pa)
      await db.query('select public.save_chronicle_person($1, $2, null, $3)', [
        c,
        randomUUID(),
        json(person({ name: 'Dee' })),
      ])
    })
    expect(byPlayer.get(pb)).toEqual([])
  })

  it('a chapter the DM adds is revealed; one a Player adds is not', async () => {
    const chapter = randomUUID()
    await asUser(pa)
    await db.query('select public.mark_news_seen($1, now())', [c])
    await asUser(pb)
    await db.query('select public.mark_news_seen($1, now())', [c])
    const got = await observe([pa, pb], async () => {
      await asUser(dm)
      await db.query('select public.create_chronicle_chapter($1, $2, $3)', [
        c,
        chapter,
        json({ episode: null, played_on: null, title: 'La caída' }),
      ])
    })
    for (const who of [pa, pb])
      expect(got.get(who)!.map((r) => r.payload)).toEqual([
        { subjects: [{ type: 'chapter', id: chapter }] },
      ])
    const byPlayer = await observe([pb], async () => {
      await asUser(pa)
      await db.query('select public.create_chronicle_chapter($1, $2, $3)', [
        c,
        randomUUID(),
        json({ episode: null, played_on: null, title: 'Mi diario' }),
      ])
    })
    expect(byPlayer.get(pb)).toEqual([])
  })
})

describe('PRE', () => {
  it('writes PRE news in PRE only, through the same observers', async () => {
    // A campaign of PRE: same accounts, PRE membership.
    await asUser(dm)
    const pc = await scalar<string>("select pre.create_campaign('Pre town') result")
    await db.query('select pre.set_campaign_modules($1, $2)', [pc, ['party', 'inventory']])
    const ch = await scalar<string>("select pre.create_character($1, 'Pre Arin') result", [pc])
    const invitation = await scalar<string>(
      'select pre.invite_character_player($1, $2, $3) result',
      [pc, ch, emails.get(pa)],
    )
    await asUser(pa)
    await db.query('select pre.respond_campaign_invitation($1, true)', [invitation])
    await asSystem()
    const before = await scalar<number>('select count(*)::int result from private.player_news')
    await asUser(dm)
    await db.query('select pre.award_gold($1, $2, $3)', [
      pc,
      json({ split: 'each', lines: [{ character_id: ch, amount: 3 }], reason: 'Pre' }),
      randomUUID(),
    ])
    expect((await raw(pa, pc, 'pre_private')).map((r) => [r.kind, r.payload.reason])).toEqual([
      ['gold_changed', 'Pre'],
    ])
    await asSystem()
    expect(await scalar<number>('select count(*)::int result from private.player_news')).toBe(
      before,
    )
    expect((await tray(pa, pc, 'pre')).map((r) => r.kind)).toEqual(['gold_changed'])
    expect(await signals(pa, pc, 'pre')).toBe(1)
  })
})

describe('review follow-ups', () => {
  it('a super admin acting through admin access reads as the DM, unnamed', async () => {
    const admin = await user('admin')
    await asSystem()
    await db.query('insert into private.super_admins(user_id) values ($1)', [admin])
    await asUser(admin)
    await db.query("select public.set_my_username('Overseer')")
    await db.query('select public.admin_enter_campaign($1)', [c])
    const quest = randomUUID()
    const got = await observe([pa], async () => {
      await asUser(admin)
      await db.query('select public.award_gold($1, $2, $3)', [
        c,
        json({ split: 'each', lines: [{ character_id: arin, amount: 1 }], reason: 'Admin' }),
        randomUUID(),
      ])
      await db.query('select public.grant_item($1,$2,$3,1,$4)', [c, arin, potion, randomUUID()])
      await db.query('select public.save_quest($1, $2, null, $3)', [
        c,
        quest,
        json({
          title: 'Orden',
          summary: '',
          status: 'active',
          published: true,
          note: '',
          objectives: [],
        }),
      ])
    })
    const ids = new Set(got.get(pa)!.map((r) => r.id))
    expect(
      got
        .get(pa)!
        .map((r) => r.kind)
        .sort(),
    ).toEqual(['gold_changed', 'item_received', 'quest_revealed'])
    const views = (await tray(pa)).filter((r) => ids.has(r.id))
    expect(views).toHaveLength(3)
    for (const v of views) expect(v).toMatchObject({ actor_name: null, actor_role: 'dm' })
    expect(JSON.stringify(views)).not.toContain('Overseer')
    // The campaign's own DM is named.
    await asUser(dm)
    await db.query('select public.grant_item($1,$2,$3,1,$4)', [c, arin, potion, randomUUID()])
    expect((await tray(pa))[0]).toMatchObject({ actor_name: 'Koka', actor_role: 'dm' })
  })

  it('over twenty items: an unlisted undo is counted, the row is struck only when all are undone', async () => {
    const definitions: string[] = []
    await asUser(dm)
    for (let n = 0; n < 22; n++)
      definitions.push(
        (
          await scalar<{ id: string }>(
            'select public.save_item_definition($1,null,null,$2,$3) result',
            [
              c,
              json({ name: `Gema ${n}`, category: 'treasure', value_gp: 1, weight_tenths: 0 }),
              randomUUID(),
            ],
          )
        ).id,
      )
    const got = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.distribute_loot($1,$2,null,$3)', [
        c,
        json(
          definitions.map((d) => ({
            character_id: arin,
            definition_id: d,
            quantity: 1,
            revision: 0,
          })),
        ),
        randomUUID(),
      ])
    })
    const [row] = got.get(pa)!
    expect((row!.payload.items as Json[]).length).toBe(20)
    expect(row!.payload.more).toBe(2)
    await asSystem()
    const events = (
      await db.query<{ id: string }>(
        `select e.id from public.inventory_events e
          where e.character_id = $1 and e.kind = 'grant' and e.undone_by is null
            and (e.after_value ->> 'definition_id')::uuid = any($2::uuid[])`,
        [arin, definitions],
      )
    ).rows.map((e) => e.id)
    expect(events).toHaveLength(22)
    const listed = new Set((row!.payload.items as Json[]).map((i) => i.event_id as string))
    const unlisted = events.filter((e) => !listed.has(e))
    const undo = async (event: string) => {
      await asUser(dm)
      await db.query('select public.undo_inventory_event($1,$2,$3)', [c, event, randomUUID()])
    }
    await undo(unlisted[0]!)
    let now = (await raw(pa)).find((r) => r.id === row!.id)!
    expect(now).toMatchObject({
      undone: false,
      payload: expect.objectContaining({ more_undone: 1 }),
    })
    expect((now.payload.items as Json[]).some((i) => i.undone)).toBe(false)
    for (const e of events.filter((x) => x !== unlisted[0])) await undo(e)
    now = (await raw(pa)).find((r) => r.id === row!.id)!
    expect(now.undone).toBe(true)
    expect(now.payload.more_undone).toBe(2)
  })

  it('two gold groups of one transaction keep their own rows; undoing one strikes only it', async () => {
    const [g1, g2] = [randomUUID(), randomUUID()]
    const got = await observe([pa], async () => {
      await asUser(dm)
      await db.exec('begin')
      for (const [g, reason] of [
        [g1, 'Primera'],
        [g2, 'Segunda'],
      ])
        await db.query('select public.award_gold($1, $2, $3)', [
          c,
          json({ split: 'each', lines: [{ character_id: arin, amount: 2 }], reason }),
          g,
        ])
      await db.exec('commit')
    })
    // Both rows share the transaction's instant; order by reason.
    expect(
      got
        .get(pa)!
        .map((r) => [r.subject_id, r.payload.reason])
        .sort((x, y) => String(x[1]).localeCompare(String(y[1]))),
    ).toEqual([
      [g1, 'Primera'],
      [g2, 'Segunda'],
    ])
    await asUser(dm)
    await db.query('select public.undo_gold($1, $2, $3)', [c, g2, randomUUID()])
    const rows = (await raw(pa)).filter((r) => r.subject_id === g1 || r.subject_id === g2)
    expect(new Map(rows.map((r) => [r.subject_id, r.undone]))).toEqual(
      new Map([
        [g1, false],
        [g2, true],
      ]),
    )
  })

  it('an archived person stays readable, as Players still see archived people in the cast', async () => {
    const eve = randomUUID()
    await asUser(dm)
    await db.query('select public.save_chronicle_person($1, $2, null, $3)', [
      c,
      eve,
      json(person({ name: 'Eve' })),
    ])
    await db.query('select public.archive_chronicle_person($1, $2, 1, true)', [c, eve])
    const entries = (await tray(pa))
      .filter((r) => r.kind === 'chronicle_revealed')
      .flatMap((r) => ((r.subject?.entries ?? []) as Json[]).map((e) => e.id))
    expect(entries).toContain(eve)
    // The Player's cast lists the archived person too, flagged.
    await asUser(pa)
    const cast = await scalar<{ people: (Json & { id: string; archived: boolean })[] }>(
      'select public.get_chronicles($1) result',
      [c],
    )
    expect(cast.people.find((p) => p.id === eve)).toMatchObject({ archived: true })
  })
})

describe('the real item writers', () => {
  it('resolve_item_change: one proposal_decided; set_item_copy writes nothing', async () => {
    await asUser(dm)
    const granted = await scalar<{ item_id: string; revision: number }>(
      'select public.grant_item($1,$2,$3,1,$4) result',
      [c, arin, potion, randomUUID()],
    )
    const proposeChange = async (name: string) => {
      await asUser(pa)
      return scalar<{ id: string; revision: number }>(
        'select public.propose_item_change($1,$2,$3,$4) result',
        [c, granted.item_id, json({ name, category: 'consumable' }), randomUUID()],
      )
    }
    const first = await proposeChange('Poción grande')
    const accepted = await observe([pa], async () => {
      await asUser(dm)
      await db.query(`select public.resolve_item_change($1,$2,'accept','copy',null,'',$3,$4)`, [
        c,
        first.id,
        first.revision,
        randomUUID(),
      ])
    })
    expect(
      accepted
        .get(pa)!
        .map((r) => [r.kind, r.payload.status, r.payload.proposal_kind, r.payload.item_name]),
    ).toEqual([['proposal_decided', 'accepted', 'change', 'Poción grande']])
    const second = await proposeChange('Poción eterna')
    const rejected = await observe([pa], async () => {
      await asUser(dm)
      await db.query(`select public.resolve_item_change($1,$2,'reject',null,null,'No',$3,$4)`, [
        c,
        second.id,
        second.revision,
        randomUUID(),
      ])
    })
    expect(rejected.get(pa)!.map((r) => [r.kind, r.payload.status, r.payload.dm_note])).toEqual([
      ['proposal_decided', 'rejected', 'No'],
    ])
    await asSystem()
    const revision = await scalar<number>(
      'select revision::int result from public.inventory_items where id = $1',
      [granted.item_id],
    )
    const copied = await observe([pa], async () => {
      await asUser(dm)
      await db.query('select public.set_item_copy($1,$2,$3,$4,$5,null,$6)', [
        c,
        granted.item_id,
        revision,
        'La de la abuela',
        'Huele a menta',
        randomUUID(),
      ])
    })
    expect(copied.get(pa)).toEqual([])
  })

  it('claim_starting_kit writes nothing; undo_starting_kit writes one kit_undone', async () => {
    const admin = await user('packer')
    await asSystem()
    await db.query('insert into private.super_admins(user_id) values ($1)', [admin])
    const fighter = (
      JSON.parse(readFileSync('tests/fixtures/srd/classes.json', 'utf8')) as {
        classes: (Json & { key: string })[]
      }
    ).classes.find((e) => e.key === 'fighter')!
    const shapes: Record<string, Json> = {
      chainMail: { category: 'armor', slot_kind: 'body', properties: { base: 16, dexCap: 0 } },
      greatsword: { category: 'weapon', slot_kind: 'two_hands' },
      flail: { category: 'weapon', slot_kind: 'one_hand' },
      javelin: { category: 'weapon', slot_kind: 'one_hand' },
      dungeoneersPack: { category: 'consumable', properties: { rations: 10 } },
    }
    const entries: Json[] = [
      { kind: 'class', ...fighter },
      ...Object.entries(shapes).map(([ref, shape]) => ({
        kind: 'item',
        key: ref.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`),
        name_en: ref,
        name_es: ref,
        data: {
          index: { key: ref, category: 'gear', weightLb: 1, costCp: 100, properties: {}, ...shape },
        },
      })),
    ]
    await asUser(admin)
    const pack = (
      await scalar<{ id: string }>('select public.save_content_pack(null, null, $1, $2) result', [
        json({ slug: 'srd-5-2-1', title_en: 'SRD', title_es: 'SRD' }),
        randomUUID(),
      ])
    ).id
    for (const e of entries)
      await db.query('select public.save_content_entry($1, null, null, $2, $3)', [
        pack,
        json(e),
        randomUUID(),
      ])
    await db.query('select public.publish_content_pack($1, 0, $2)', [pack, randomUUID()])
    await asSystem()
    const packRevision = await scalar<number>(
      'select revision result from public.content_packs where id=$1',
      [pack],
    )
    await asUser(admin)
    await db.query('select public.set_content_pack_visibility($1, $2, $3, $4)', [
      pack,
      packRevision,
      'public',
      randomUUID(),
    ])
    await asUser(dm)
    const kc = await scalar<string>("select public.create_campaign('Kit town') result")
    await db.query('select public.set_campaign_modules($1, $2)', [kc, ['party', 'inventory']])
    const kid = await scalar<string>("select public.create_character($1, 'Kid') result", [kc])
    const invitation = await scalar<string>(
      'select public.invite_character_player($1, $2, $3) result',
      [kc, kid, emails.get(pa)],
    )
    await asUser(pa)
    await db.query('select public.respond_campaign_invitation($1, true)', [invitation])
    await asSystem()
    await db.query(
      `update public.character_sheets set status = 'complete',
          build = jsonb_build_object('classKey', 'fighter', 'baseAbilities',
            jsonb_build_object('str', 15, 'dex', 14, 'con', 13, 'int', 10, 'wis', 12, 'cha', 8))
        where character_id = $1`,
      [kid],
    )
    const claimed = await observe(
      [pa],
      async () => {
        await asUser(dm)
        const kit = await scalar<{ items: Json[]; gold: number }>(
          'select public.claim_starting_kit($1,$2,$3,$4) result',
          [kc, kid, json({ class_option: 'A', background_option: null }), randomUUID()],
        )
        expect(kit.items.length).toBeGreaterThan(0)
        expect(kit.gold).toBeGreaterThan(0)
      },
      kc,
    )
    expect(claimed.get(pa)).toEqual([])
    const undone = await observe(
      [pa],
      async () => {
        await asUser(dm)
        await db.query('select public.undo_starting_kit($1, $2, $3)', [kc, kid, randomUUID()])
      },
      kc,
    )
    expect(undone.get(pa)!.map((r) => [r.kind, r.character_id])).toEqual([['kit_undone', kid]])
    const payload = undone.get(pa)![0]!.payload
    expect(payload.items_back).toBeGreaterThan(0)
    expect(payload.gold_back).toBeGreaterThan(0)
  })
})
