import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-255: the DM command centre reads what waits on the DM in one call, prepares every campaign's
// table (older ones included) and opens the live session explicitly.
const migration = '20270219120000_dm_command_centre.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type Order = Json & { id: string; offered: boolean; first_item: string | null; line_count: number }
type Home = {
  orders: Order[]
  orders_pending: number
  proposals_pending: number
  invitations_pending: number
  unlinked_players: number
  prep: Json
}
type Live = Json & { opened: boolean; session: (Json & { id: string; episode: number }) | null }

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
const count = async (sql: string, args: unknown[] = []) => {
  await asSystem()
  return Number(await scalar(sql, args))
}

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
const invite = async (c: string, by: string, email: string) => {
  await asUser(by)
  return scalar<string>('select public.invite_campaign_member($1, $2) result', [c, email])
}
const join = async (c: string, by: string, who: string) => {
  const invitation = await invite(c, by, emails.get(who)!)
  await asUser(who)
  await db.query('select public.respond_campaign_invitation($1, true)', [invitation])
}
const createdCampaign = (name: string, schema = 'public') =>
  scalar<string>(
    `select ${schema}.create_campaign_with_content($1, '', '[]'::jsonb, array['party'], 'coast', false, 'es', $2) result`,
    [name, randomUUID()],
  )
const plainCampaign = (name: string) =>
  scalar<string>('select public.create_campaign($1) result', [name])

const home = (c: string, schema = 'public') =>
  scalar<Home>(`select ${schema}.get_dm_home($1) result`, [c])
const open = (c: string, request = randomUUID(), schema = 'public') =>
  scalar<Live>(`select ${schema}.open_chronicle_session($1, $2) result`, [c, request])
const hide = (c: string, schema = 'public') =>
  scalar<Json | null>(`select ${schema}.update_campaign_start($1, 'hide_prep') result`, [c])
const startOf = (c: string) =>
  scalar<Json | null>('select public.get_campaign_start($1) result', [c])
const liveSignal = async (c: string) => {
  await asSystem()
  return (
    (
      await db.query<{ live: number }>(
        'select live_revision::int live from public.chronicle_signals where campaign_id = $1',
        [c],
      )
    ).rows[0]?.live ?? 0
  )
}
const starts = async (c: string, schema = 'public') => {
  await asSystem()
  return (
    await db.query<{ origin: string; prep_hidden: boolean; starter_notice: string }>(
      `select origin, prep_hidden, starter_notice from ${schema}.campaign_starts where campaign_id = $1`,
      [c],
    )
  ).rows
}
async function refused(sql: string, args: unknown[], pattern = /Forbidden|permission denied/) {
  await expect(db.query(sql, args)).rejects.toThrow(pattern)
}

let admin: string, dm: string, player: string, player2: string, player3: string
let outsider: string, otherDm: string, inactive: string
let legacyCreated: string, legacyOld: string, old: string, fresh: string, elsewhere: string
let arin: string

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

  admin = await user('admin')
  dm = await user('dm')
  player = await user('player')
  player2 = await user('player2')
  player3 = await user('player3')
  outsider = await user('outsider')
  otherDm = await user('otherdm')
  inactive = await user('inactive')
  await asSystem()
  await db.query('insert into private.super_admins (user_id) values ($1)', [admin])
  // Campaigns that exist before the migration: one with a RYT-246 start record, one without.
  await asUser(dm)
  legacyCreated = await createdCampaign('Created before')
  legacyOld = await plainCampaign('Older still')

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

  await asUser(dm)
  old = await plainCampaign('Eryndor')
  fresh = await createdCampaign('New table')
  await asUser(otherDm)
  elsewhere = await plainCampaign('Winter Keep')
  await asUser(dm)
  arin = await scalar<string>("select public.create_character($1, 'Arin') result", [old])
  const linkInvite = await scalar<string>(
    'select public.invite_character_player($1, $2, $3) result',
    [old, arin, emails.get(player)],
  )
  await asUser(player)
  await db.query('select public.respond_campaign_invitation($1, true)', [linkInvite])
  await join(old, dm, player2)
  await join(old, dm, player3)
  await asSystem()
  // player3's only character is archived: still without a character.
  await db.query(
    "insert into public.characters (campaign_id, user_id, name, is_active, archived_at) values ($1, $2, 'Gone', false, now())",
    [old, player3],
  )
  await db.query(
    "insert into public.campaign_members (campaign_id, user_id, role, active) values ($1, $2, 'player', false)",
    [old, inactive],
  )
}, 180000)
afterAll(() => db.close())

describe('who reaches the command centre', () => {
  it('anon executes none of the functions', async () => {
    await asAnon()
    await refused('select public.get_dm_home($1)', [old], /permission denied/)
    await refused(
      'select public.open_chronicle_session($1, $2)',
      [old, randomUUID()],
      /permission denied/,
    )
    await refused(
      "select public.update_campaign_start($1, 'hide_prep')",
      [old],
      /permission denied/,
    )
    await asSystem()
    for (const fn of ['get_dm_home(uuid)', 'open_chronicle_session(uuid,uuid)'])
      for (const schema of ['public', 'pre']) {
        const row = (
          await db.query<Json>(
            `select has_function_privilege('anon', $1, 'execute') anon,
                has_function_privilege('authenticated', $1, 'execute') authed,
                p.prosecdef definer, p.proconfig config
               from pg_proc p where p.oid = $1::regprocedure`,
            [`${schema}.${fn}`],
          )
        ).rows[0]
        expect(row).toEqual({
          anon: false,
          authed: true,
          definer: true,
          config: ['search_path=""'],
        })
      }
  })

  it('an outsider, an inactive member, a Player and another DM are refused, and nothing is written', async () => {
    await asUser(dm)
    await db.query('select public.set_campaign_modules($1, $2)', [old, ['party', 'chronicles']])
    for (const who of [outsider, inactive, player, otherDm]) {
      await asUser(who)
      await refused('select public.get_dm_home($1)', [old])
      await refused('select public.open_chronicle_session($1, $2)', [old, randomUUID()])
      await refused("select public.update_campaign_start($1, 'hide_prep')", [old])
    }
    // With the chronicles off for Players the gate refuses them before the DM check.
    await asUser(dm)
    await db.query('select public.set_campaign_modules($1, $2)', [old, ['party']])
    await asUser(player)
    await refused('select public.open_chronicle_session($1, $2)', [old, randomUUID()])
    expect(await starts(old)).toEqual([])
    expect(
      await count('select count(*) result from public.chronicle_sessions where campaign_id = $1', [
        old,
      ]),
    ).toBe(0)
    expect(await liveSignal(old)).toBe(0)
  })

  it('admin access reads and acts as the DM only in the campaign entered', async () => {
    await asUser(admin)
    await refused('select public.get_dm_home($1)', [old])
    await db.query('select public.admin_enter_campaign($1)', [old])
    expect((await home(old)).unlinked_players).toBe(2)
    await refused('select public.get_dm_home($1)', [elsewhere])
    await db.query('select public.admin_exit_campaign($1)', [old])
    await refused('select public.get_dm_home($1)', [old])
  })
})

describe('what waits on the DM', () => {
  it('an older campaign with nothing yet reads empty lists and its facts', async () => {
    await asUser(dm)
    expect(await home(old)).toEqual({
      orders: [],
      orders_pending: 0,
      proposals_pending: 0,
      invitations_pending: 0,
      unlinked_players: 2,
      prep: {
        recorded: false,
        hidden: false,
        players: 3,
        storeroom_live: 0,
        encounters: 0,
        session_started: false,
      },
    })
    await asUser(otherDm)
    expect((await home(elsewhere)).prep).toMatchObject({ players: 0, recorded: false })
  })

  it('lists the five oldest pending orders, offers marked, counting only pending ones', async () => {
    await asUser(dm)
    const definition = async (name: string, translations: Json | null = null) =>
      (
        await scalar<{ id: string }>(
          'select public.save_item_definition($1, null, null, $2, $3) result',
          [
            old,
            JSON.stringify({ name, category: 'gear', value_gp: 10, translations }),
            randomUUID(),
          ],
        )
      ).id
    const rope = await definition('Rope', {
      en: { name: 'Rope', description: '' },
      es: { name: 'Cuerda', description: '' },
    })
    const lamp = await definition('Lamp')
    const shop = await scalar<string>('select public.save_shop($1, null, null, $2, $3) result', [
      old,
      JSON.stringify({ name: 'Bazaar', visibility: 'party', mode: 'approval', resale_percent: 50 }),
      randomUUID(),
    ])
    const listing = (definitionId: string) =>
      scalar<string>('select public.save_listing($1, $2, null, null, $3, $4) result', [
        old,
        shop,
        JSON.stringify({ definition_id: definitionId, price: 10 }),
        randomUUID(),
      ])
    const ropeListing = await listing(rope)
    const lampListing = await listing(lamp)
    await asSystem()
    await db.query("select private.move_gold($1, $2, 1000, 'manual', null)", [old, arin])
    await asUser(player)
    const checkout = async (lines: Json[]) =>
      (
        await scalar<{ order_id: string }>(
          'select public.checkout($1, $2, $3, $4, $5, $6) result',
          [old, shop, arin, JSON.stringify(lines), '', randomUUID()],
        )
      ).order_id
    const both = await checkout([
      { listing_id: lampListing, quantity: 2 },
      { listing_id: ropeListing, quantity: 1 },
    ])
    const sameAsListed = await checkout([
      { listing_id: ropeListing, quantity: 1, offered_price: 10 },
    ])
    const haggled = await checkout([{ listing_id: lampListing, quantity: 1, offered_price: 4 }])
    const approved = await checkout([{ listing_id: ropeListing, quantity: 1 }])
    const rejected = await checkout([{ listing_id: ropeListing, quantity: 1 }])
    const later = [] as string[]
    for (let i = 0; i < 3; i++)
      later.push(await checkout([{ listing_id: lampListing, quantity: 1 }]))
    await asUser(dm)
    await db.query("select public.respond_order($1, $2, 'approve', null, '', $3)", [
      old,
      approved,
      randomUUID(),
    ])
    await db.query("select public.respond_order($1, $2, 'reject', null, '', $3)", [
      old,
      rejected,
      randomUUID(),
    ])
    await asSystem()
    // An order without lines, oldest of all, and a fixed order of creation.
    const empty = randomUUID()
    await db.query(
      `insert into public.shop_orders (id, campaign_id, shop_id, character_id, actor_id, kind, status)
         values ($1, $2, $3, $4, $5, 'purchase', 'pending')`,
      [empty, old, shop, arin, player],
    )
    const sequence = [empty, both, sameAsListed, haggled, approved, rejected, ...later]
    for (const [i, id] of sequence.entries())
      await db.query(
        "update public.shop_orders set created_at = now() - interval '1 hour' + $2 * interval '1 minute' where id = $1",
        [id, i],
      )
    // Another campaign's pending order never shows here.
    await asUser(dm)
    const view = await home(old)
    expect(view.orders_pending).toBe(7)
    expect(view.orders.map((o) => o.id)).toEqual([empty, both, sameAsListed, haggled, later[0]])
    expect(view.orders[0]).toMatchObject({
      line_count: 0,
      first_item: null,
      offered: false,
      total: 0,
    })
    expect(view.orders[1]).toMatchObject({
      kind: 'purchase',
      shop_id: shop,
      shop_name: 'Bazaar',
      character_id: arin,
      character_name: 'Arin',
      total: 30,
      line_count: 2,
      first_item: 'Lamp',
      first_item_translations: null,
      offered: false,
    })
    expect(view.orders[2]).toMatchObject({
      first_item: 'Rope',
      first_item_translations: { es: { name: 'Cuerda' } },
      offered: false,
    })
    expect(view.orders[3]).toMatchObject({ offered: true, total: 4 })
    expect(Object.keys(view.orders[0]!).sort()).toEqual(
      [
        'character_id',
        'character_name',
        'created_at',
        'first_item',
        'first_item_translations',
        'id',
        'kind',
        'line_count',
        'offered',
        'shop_id',
        'shop_name',
        'total',
      ].sort(),
    )
  })

  it('counts pending proposals and live invitations, never decided or expired ones', async () => {
    await asSystem()
    for (const status of ['pending', 'pending', 'rejected', 'cancelled'])
      await db.query(
        `insert into public.item_proposals (campaign_id, character_id, proposed_by, draft, quantity, status)
           values ($1, $2, $3, '{}'::jsonb, 1, $4)`,
        [old, arin, player, status],
      )
    await invite(old, dm, 'ghost@example.com')
    const expired = await invite(old, dm, 'late@example.com')
    const declined = await invite(old, dm, emails.get(outsider)!)
    await asUser(outsider)
    await db.query('select public.respond_campaign_invitation($1, false)', [declined])
    await asSystem()
    await db.query(
      "update public.campaign_invitations set created_at = now() - interval '2 days', expires_at = now() - interval '1 hour' where id = $1",
      [expired],
    )
    await asUser(dm)
    expect(await home(old)).toMatchObject({ proposals_pending: 2, invitations_pending: 1 })
  })
})

describe('the preparation card for every campaign', () => {
  it('works out an older campaign from what it has', async () => {
    await asUser(dm)
    // The storeroom from the order test holds two items; an archived one does not count.
    await asSystem()
    await db.query(
      "insert into public.item_definitions (campaign_id, name, category, origin, archived) values ($1, 'Old map', 'gear', 'dm', true)",
      [old],
    )
    await db.query("insert into public.encounters (campaign_id, name) values ($1, 'Ambush')", [old])
    await asUser(dm)
    expect((await home(old)).prep).toEqual({
      recorded: false,
      hidden: false,
      players: 3,
      storeroom_live: 2,
      encounters: 1,
      session_started: false,
    })
    await asSystem()
    await db.query("update public.encounters set status = 'ended' where campaign_id = $1", [old])
    await asUser(dm)
    expect((await home(old)).prep).toMatchObject({ encounters: 1, session_started: true })
    // A first live note starts it too, in a campaign without encounters.
    await asUser(otherDm)
    await db.query('select public.add_chronicle_live_note($1, $2, $3)', [
      elsewhere,
      randomUUID(),
      JSON.stringify({
        kind: 'text',
        body: 'Arrival',
        dm_only: true,
        noted_at: new Date().toISOString(),
      }),
    ])
    expect((await home(elsewhere)).prep).toMatchObject({ encounters: 0, session_started: true })
  })

  it('keeps the start rows written before the migration as created', async () => {
    expect(await starts(legacyCreated)).toEqual([
      { origin: 'created', prep_hidden: false, starter_notice: 'closed' },
    ])
    expect(await starts(legacyOld)).toEqual([])
    await asUser(dm)
    expect(await startOf(legacyCreated)).toMatchObject({ prep_hidden: false })
    expect((await home(legacyCreated)).prep).toMatchObject({ recorded: true, hidden: false })
    expect(await startOf(legacyOld)).toBeNull()
  })

  it('Ocultar on an older campaign writes exactly one hidden row and changes nothing else', async () => {
    await asUser(dm)
    expect(await hide(old)).toBeNull()
    expect(await hide(old)).toBeNull()
    expect(await starts(old)).toEqual([
      { origin: 'hidden', prep_hidden: true, starter_notice: 'closed' },
    ])
    await asUser(dm)
    expect(await startOf(old)).toBeNull()
    expect((await home(old)).prep).toMatchObject({ recorded: false, hidden: true })
    await refused(
      "select public.update_campaign_start($1, 'close_notice')",
      [old],
      /Invalid request/,
    )
    await refused(
      'select public.undo_starter_items($1, $2)',
      [old, randomUUID()],
      /Invalid request/,
    )
    await refused("select public.update_campaign_start($1, 'other')", [old], /Invalid request/)
    expect(await starts(old)).toEqual([
      { origin: 'hidden', prep_hidden: true, starter_notice: 'closed' },
    ])
  })

  it('Ocultar on a new campaign keeps its start record', async () => {
    await asUser(dm)
    expect(await hide(fresh)).toMatchObject({ prep_hidden: true, starter_notice: 'closed' })
    expect(await starts(fresh)).toEqual([
      { origin: 'created', prep_hidden: true, starter_notice: 'closed' },
    ])
    await asUser(dm)
    expect((await home(fresh)).prep).toMatchObject({ recorded: true, hidden: true, players: 0 })
    expect(
      await scalar<Json>("select public.update_campaign_start($1, 'close_notice') result", [fresh]),
    ).toMatchObject({ prep_hidden: true })
  })
})

describe('opening the live session', () => {
  it('the DM opens it with the chronicles off for Players; the same request opens nothing more', async () => {
    await asUser(dm)
    await refused('select public.open_chronicle_session($1, null)', [old], /Invalid request/)
    const before = await liveSignal(old)
    const request = randomUUID()
    await asUser(dm)
    const first = await open(old, request)
    expect(first).toMatchObject({ dm: true, opened: true, notes: [] })
    expect(first.session).toMatchObject({ episode: 1, closed_at: null })
    expect(await liveSignal(old)).toBe(before)
    await asUser(dm)
    const again = await open(old, request)
    expect(again.opened).toBe(true)
    expect(again.session!.id).toBe(first.session!.id)
    const other = await open(old)
    expect(other.opened).toBe(false)
    expect(other.session!.id).toBe(first.session!.id)
    expect(await liveSignal(old)).toBe(before)
    expect(
      await count('select count(*) result from public.chronicle_sessions where campaign_id = $1', [
        old,
      ]),
    ).toBe(1)
    // The request id belongs to this call: another campaign or account under it is refused.
    await asUser(dm)
    await refused(
      'select public.open_chronicle_session($1, $2)',
      [fresh, request],
      /Request mismatch/,
    )
    await asUser(admin)
    await db.query('select public.admin_enter_campaign($1)', [old])
    await refused(
      'select public.open_chronicle_session($1, $2)',
      [old, request],
      /Request mismatch/,
    )
    expect((await open(old)).session!.id).toBe(first.session!.id)
    await db.query('select public.admin_exit_campaign($1)', [old])
  })

  it("a Player's note lands in the session the DM opened; after the close a new one opens", async () => {
    await asUser(dm)
    await db.query('select public.set_campaign_modules($1, $2)', [old, ['party', 'chronicles']])
    const opened = (await open(old)).session!
    await asUser(player)
    // Hidden from Players until the first shared note, like a session of DM-only notes.
    expect(await scalar<Live>('select public.get_chronicle_live($1) result', [old])).toMatchObject({
      dm: false,
      session: null,
      notes: [],
    })
    await refused('select public.open_chronicle_session($1, $2)', [old, randomUUID()])
    const note = await scalar<{ session: { id: string } }>(
      'select public.add_chronicle_live_note($1, $2, $3) result',
      [
        old,
        randomUUID(),
        JSON.stringify({
          kind: 'text',
          body: 'We reach the gate',
          dm_only: false,
          noted_at: new Date().toISOString(),
        }),
      ],
    )
    expect(note.session.id).toBe(opened.id)
    await asUser(dm)
    await db.query('select public.close_chronicle_session($1, $2, $3, $4)', [
      old,
      opened.id,
      randomUUID(),
      JSON.stringify({ episode: 1, title: 'The gate', played_on: null }),
    ])
    const request = randomUUID()
    const next = await open(old, request)
    expect(next).toMatchObject({ opened: true, session: { episode: 2 } })
    expect(next.session!.id).not.toBe(opened.id)
    // A retry after that session closed reads the current state and opens nothing.
    await db.query('select public.close_chronicle_session($1, $2, $3, $4)', [
      old,
      next.session!.id,
      randomUUID(),
      JSON.stringify({ episode: 2, title: 'The hall', played_on: null }),
    ])
    expect(await open(old, request)).toMatchObject({ opened: true, session: null })
    expect(
      await count('select count(*) result from public.chronicle_sessions where campaign_id = $1', [
        old,
      ]),
    ).toBe(2)
  })

  it('keeps the quota of 1000 sessions per campaign', async () => {
    await asSystem()
    await db.query(
      `insert into public.chronicle_sessions (id, campaign_id, episode, opened_at, closed_at)
         select gen_random_uuid(), $1, 1, now(), now() from generate_series(1, 1000)`,
      [fresh],
    )
    await asUser(dm)
    await refused(
      'select public.open_chronicle_session($1, $2)',
      [fresh, randomUUID()],
      /Quota exceeded/,
    )
    expect(
      await count(
        'select count(*) result from public.chronicle_sessions where campaign_id = $1 and closed_at is null',
        [fresh],
      ),
    ).toBe(0)
  })
})

describe('PRE', () => {
  it('runs the same functions on pre, writing only there', async () => {
    await asUser(outsider)
    await refused('select pre.get_dm_home($1)', [legacyOld])
    await refused('select pre.open_chronicle_session($1, $2)', [legacyOld, randomUUID()])
    await refused("select pre.update_campaign_start($1, 'hide_prep')", [legacyOld])
    await asUser(dm)
    expect((await home(legacyOld, 'pre')).prep).toMatchObject({ recorded: false, hidden: false })
    expect((await home(legacyCreated, 'pre')).prep).toMatchObject({ recorded: true })
    expect(await hide(legacyOld, 'pre')).toBeNull()
    expect(await starts(legacyOld, 'pre')).toEqual([
      { origin: 'hidden', prep_hidden: true, starter_notice: 'closed' },
    ])
    expect(await starts(legacyOld)).toEqual([])
    await asUser(dm)
    expect(await open(legacyOld, randomUUID(), 'pre')).toMatchObject({ opened: true })
    expect(
      await count('select count(*) result from pre.chronicle_sessions where campaign_id = $1', [
        legacyOld,
      ]),
    ).toBe(1)
    expect(
      await count('select count(*) result from public.chronicle_sessions where campaign_id = $1', [
        legacyOld,
      ]),
    ).toBe(0)
  })
})
