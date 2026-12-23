import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-254: the player news RPCs. Every caller reads and marks only their own rows; the campaign's
// DM, other Players, outsiders, other DMs, admin access and OAuth tokens never reach them.
const migration = '20270216120000_player_news.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type View = Json & {
  id: string
  kind: string
  module: string
  subject_id: string | null
  payload: Json
  seen: boolean
  card_pending: boolean
  updated_at: string
}
type Summary = {
  campaign_id: string
  unseen: number
  modules: string[]
  cards: number
  latest_at: string | null
}

const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query(
    "select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', '', false)",
    [id],
  )
}
const asAnon = async () => {
  await db.exec('reset role; set role anon')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query(
    "select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)",
  )
}
const scalar = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
const json = (value: unknown) => JSON.stringify(value)
const refused = (sql: string, args: unknown[], error: RegExp = /Forbidden/) =>
  expect(db.query(sql, args)).rejects.toThrow(error)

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
async function seat(camp: string, master: string, ch: string, who: string) {
  await asUser(master)
  const invitation = await scalar<string>(
    'select public.invite_character_player($1, $2, $3) result',
    [camp, ch, emails.get(who)],
  )
  await asUser(who)
  await db.query('select public.respond_campaign_invitation($1, true)', [invitation])
}

let dm: string, pa: string, pb: string, dmB: string, outsider: string, admin: string, gone: string
let c: string, cB: string, arin: string, bea: string, dmBChar: string, potion: string

const list = async (who: string, camp = c, before: string | null = null, max = 50) => {
  await asUser(who)
  return scalar<{ rows: View[]; next_before: string | null }>(
    'select public.list_my_news($1, $2, $3) result',
    [camp, before, max],
  )
}
const summary = async (who: string, camp: string | null = c) => {
  await asUser(who)
  return (await db.query<Summary>('select * from public.news_summary($1)', [camp])).rows
}
const give = async (ch: string, amount = 1) => {
  await asUser(dm)
  return scalar<{ item_id: string; event_id: string }>(
    'select public.grant_item($1,$2,$3,$4,$5) result',
    [c, ch, potion, amount, randomUUID()],
  )
}
const award = async (ch: string, reason: string, camp = c, master = dm) => {
  await asUser(master)
  await db.query('select public.award_gold($1, $2, $3)', [
    camp,
    json({ split: 'each', lines: [{ character_id: ch, amount: 5 }], reason }),
    randomUUID(),
  ])
}
const signalCount = async (who: string) => {
  await asSystem()
  return scalar<number>('select count(*)::int result from public.news_signals where user_id = $1', [
    who,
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
  dmB = await user('dmb')
  outsider = await user('outsider')
  admin = await user('admin')
  gone = await user('gone')
  await asUser(dm)
  c = await scalar<string>("select public.create_campaign('News town') result")
  await db.query('select public.set_campaign_modules($1, $2)', [
    c,
    ['party', 'inventory', 'shops', 'quests', 'chronicles'],
  ])
  arin = await scalar<string>("select public.create_character($1, 'Arin') result", [c])
  bea = await scalar<string>("select public.create_character($1, 'Bea') result", [c])
  const goneChar = await scalar<string>("select public.create_character($1, 'Gone') result", [c])
  await seat(c, dm, arin, pa)
  await seat(c, dm, bea, pb)
  await seat(c, dm, goneChar, gone)
  await asUser(dm)
  potion = (
    await scalar<{ id: string }>('select public.save_item_definition($1,null,null,$2,$3) result', [
      c,
      json({ name: 'Potion', category: 'consumable', value_gp: 10, weight_tenths: 1 }),
      randomUUID(),
    ])
  ).id
  await asUser(dmB)
  cB = await scalar<string>("select public.create_campaign('Winter Keep') result")
  dmBChar = await scalar<string>("select public.create_character($1, 'Foreigner') result", [cB])
  await seat(cB, dmB, dmBChar, pa)
  await asUser(dmB)
  await db.query('select public.set_campaign_modules($1, $2)', [cB, ['party', 'inventory']])
  await asSystem()
  await db.query('insert into private.super_admins(user_id) values ($1)', [admin])
  await asUser(admin)
  await db.query('select public.admin_enter_campaign($1)', [c])
  // A member who left keeps rows that nobody can read.
  await give(goneChar)
  await asUser(dm)
  await db.query('select public.change_campaign_member($1, $2, null)', [c, gone])
}, 300000)
afterAll(() => db.close())

const rpcs: [string, unknown[]][] = [
  ['select public.list_my_news($1)', ['c']],
  ['select * from public.news_summary($1)', ['c']],
  ['select public.mark_news_seen($1, now())', ['c']],
  ["select public.mark_news_module_seen($1, 'inventory')", ['c']],
  ['select public.mark_news_card_shown($1, $2)', ['c', [randomUUID()]]],
]
const withCampaign = (args: unknown[], camp: string) => args.map((a) => (a === 'c' ? camp : a))

describe('denials', () => {
  it('anon executes nothing and reads no signal', async () => {
    await asAnon()
    for (const [sql, args] of rpcs) await refused(sql, withCampaign(args, c), /permission denied/)
    await refused('select public.news_summary()', [], /permission denied/)
    await refused('select * from public.news_signals', [], /permission denied/)
  })

  it('no client reads or writes the tables directly', async () => {
    await give(arin)
    await asUser(pa)
    await refused('select * from private.player_news', [], /permission denied/)
    await refused('select * from private.player_news_reads', [], /permission denied/)
    await refused(
      'insert into public.news_signals(user_id, campaign_id) values ($1, $2)',
      [pa, c],
      /permission denied/,
    )
    await refused('delete from public.news_signals', [], /permission denied/)
    await refused('update public.news_signals set created_at = now()', [], /permission denied/)
    for (const helper of [
      "select private.news_put($1, $2, null, 'level_available', null, '{}')",
      'select private.news_signal($2, $1)',
    ])
      await refused(helper, [c, pa], /permission denied/)
  })

  it.each([
    ['an outsider', () => outsider],
    ['a DM of another campaign', () => dmB],
    ['a super admin through admin access', () => admin],
    ['a member who left', () => gone],
  ])('%s gets Forbidden on every RPC of the campaign', async (_label, who) => {
    await asUser(who())
    for (const [sql, args] of rpcs) await refused(sql, withCampaign(args, c))
  })

  it('an OAuth token gets Forbidden whatever it carries, and reads no signal rows', async () => {
    await give(arin)
    await asUser(pa)
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      json({ sub: pa, client_id: randomUUID() }),
    ])
    for (const [sql, args] of rpcs) await refused(sql, withCampaign(args, c))
    await refused('select * from public.news_summary()', [])
    expect((await db.query('select * from public.news_signals')).rows).toEqual([])
  })

  it('the campaign DM gets no rows, zeros and no route to a Player seen state', async () => {
    await give(arin)
    expect(await list(dm)).toEqual({ rows: [], next_before: null })
    expect(await summary(dm)).toEqual([
      { campaign_id: c, unseen: 0, modules: [], cards: 0, latest_at: null },
    ])
    expect(await summary(dm, null)).toEqual([])
    await asUser(dm)
    expect(await scalar('select public.mark_news_seen($1, now()) result', [c])).toBe(0)
    await db.query("select public.mark_news_module_seen($1, 'inventory')", [c])
    await asSystem()
    expect(
      await scalar<number>(
        'select count(*)::int result from private.player_news_reads where user_id = $1',
        [dm],
      ),
    ).toBe(0)
    // Marking the Player's row ids does nothing to it.
    const row = (await list(pa)).rows[0]!
    await asUser(dm)
    await db.query('select public.mark_news_card_shown($1, $2)', [c, [row.id]])
    expect((await list(pa)).rows[0]).toMatchObject({ id: row.id, seen: false, card_pending: true })
    await asUser(dm)
    expect(
      (await db.query('select * from public.news_signals where user_id = $1', [pa])).rows,
    ).toEqual([])
  })

  it('another Player of the campaign reads only their own rows and signals', async () => {
    await award(arin, 'Solo para Arin')
    await award(bea, 'Solo para Bea')
    const a = (await list(pa)).rows
    const b = (await list(pb)).rows
    expect(a.every((r) => r.character_id === arin)).toBe(true)
    expect(b.every((r) => r.character_id === bea)).toBe(true)
    expect(JSON.stringify(a)).not.toContain('Solo para Bea')
    expect(JSON.stringify(b)).not.toContain('Solo para Arin')
    await asUser(pb)
    const seenSignals = await db.query<{ user_id: string }>(
      'select user_id from public.news_signals',
    )
    expect(new Set(seenSignals.rows.map((r) => r.user_id))).toEqual(new Set([pb]))
    // Marking another Player's row ids changes nothing for them.
    await asUser(pb)
    await db.query('select public.mark_news_card_shown($1, $2)', [
      c,
      a.slice(0, 1).map((r) => r.id),
    ])
    expect((await list(pa)).rows.find((r) => r.id === a[0]!.id)).toMatchObject({ seen: false })
  })

  it('refuses bad arguments', async () => {
    await asUser(pa)
    await refused('select public.list_my_news($1, null, 0)', [c], /Invalid request/)
    await refused('select public.list_my_news($1, null, 101)', [c], /Invalid request/)
    await refused('select public.mark_news_seen($1, null)', [c], /Invalid request/)
    await refused("select public.mark_news_module_seen($1, 'combat')", [c], /Invalid request/)
    await refused('select public.mark_news_card_shown($1, $2)', [c, []], /Invalid request/)
    await refused(
      'select public.mark_news_card_shown($1, $2)',
      [c, Array.from({ length: 21 }, () => randomUUID())],
      /Invalid request/,
    )
  })
})

describe('reading and marking', () => {
  it('lists newest first with the row shape the client reads', async () => {
    const granted = await give(arin, 3)
    const [row] = (await list(pa)).rows
    expect(row).toEqual({
      id: expect.any(String),
      kind: 'item_received',
      module: 'inventory',
      subject_id: granted.item_id,
      character_id: arin,
      character_name: 'Arin',
      actor_name: null,
      actor_role: 'dm',
      payload: {
        items: [
          {
            event_id: granted.event_id,
            item_id: granted.item_id,
            definition_id: potion,
            name: 'Potion',
            quantity: 3,
          },
        ],
      },
      subject: { title: 'Potion', picture_path: null },
      created_at: expect.any(String),
      updated_at: expect.any(String),
      session: null,
      seen: false,
      card_pending: true,
      undone: false,
      away: false,
    })
  })

  it('pages with next_before inside the window', async () => {
    for (let n = 0; n < 3; n++) await give(arin)
    const first = await list(pa, c, null, 2)
    expect(first.rows).toHaveLength(2)
    expect(first.next_before).toBe(first.rows[1]!.updated_at)
    const second = await list(pa, c, first.next_before, 2)
    expect(second.rows.map((r) => r.id)).not.toContain(first.rows[0]!.id)
    expect(new Date(second.rows[0]!.updated_at) < new Date(first.next_before!)).toBe(true)
    // Rows older than 30 days are not read.
    await asSystem()
    await db.query(
      "update private.player_news set created_at = now() - interval '31 days' where id = $1",
      [first.rows[0]!.id],
    )
    expect((await list(pa)).rows.map((r) => r.id)).not.toContain(first.rows[0]!.id)
  })

  it('marks what the tray showed as seen; later rows stay unseen; a signal follows', async () => {
    const shown = (await list(pa)).rows
    const until = shown[0]!.updated_at
    await give(arin)
    const before = await signalCount(pa)
    await asUser(pa)
    const marked = await scalar<number>('select public.mark_news_seen($1, $2) result', [c, until])
    expect(marked).toBeGreaterThan(0)
    expect(await signalCount(pa)).toBe(before + 1)
    const rows = (await list(pa)).rows
    expect(rows[0]).toMatchObject({ seen: false })
    expect(rows.filter((r) => !r.seen)).toHaveLength(1)
    const [sum] = await summary(pa)
    expect(sum).toMatchObject({ campaign_id: c, unseen: 1, cards: 1 })
    // Marking again changes nothing and sends nothing.
    await asUser(pa)
    expect(await scalar('select public.mark_news_seen($1, $2) result', [c, until])).toBe(0)
    expect(await signalCount(pa)).toBe(before + 1)
  })

  it('the loot card shows once; module dots clear on a visit', async () => {
    await give(arin)
    const pending = (await list(pa)).rows.filter((r) => r.card_pending)
    expect(pending.length).toBeGreaterThan(0)
    await asUser(pa)
    await db.query('select public.mark_news_card_shown($1, $2)', [c, pending.map((r) => r.id)])
    expect((await list(pa)).rows.filter((r) => r.card_pending)).toEqual([])
    expect((await summary(pa))[0]).toMatchObject({ cards: 0, unseen: 0, modules: ['inventory'] })
    await asUser(pa)
    await db.query("select public.mark_news_module_seen($1, 'inventory')", [c])
    expect((await summary(pa))[0]!.modules).toEqual([])
    await give(arin)
    expect((await summary(pa))[0]).toMatchObject({ modules: ['inventory'], unseen: 1, cards: 1 })
  })

  it('a module visit signals only when a dot actually clears', async () => {
    await give(arin)
    const before = await signalCount(pa)
    await asUser(pa)
    await db.query("select public.mark_news_module_seen($1, 'inventory')", [c])
    expect(await signalCount(pa)).toBe(before + 1)
    await asUser(pa)
    await db.query("select public.mark_news_module_seen($1, 'inventory')", [c])
    await db.query("select public.mark_news_module_seen($1, 'quests')", [c])
    expect(await signalCount(pa)).toBe(before + 1)
  })

  it('a module switched off hides its rows from the list and the counts', async () => {
    await give(arin)
    await asUser(dm)
    await db.query('select public.set_campaign_modules($1, $2)', [c, ['party', 'quests']])
    expect((await list(pa)).rows.filter((r) => r.module === 'inventory')).toEqual([])
    expect((await summary(pa))[0]).toMatchObject({ unseen: 0, cards: 0, modules: [] })
    await asUser(dm)
    await db.query('select public.set_campaign_modules($1, $2)', [
      c,
      ['party', 'inventory', 'shops', 'quests', 'chronicles'],
    ])
    expect((await summary(pa))[0]!.unseen).toBeGreaterThan(0)
  })

  it('the hub summary lists every campaign where the caller plays', async () => {
    await award(dmBChar, 'Invierno', cB, dmB)
    const all = await summary(pa, null)
    expect(all.map((r) => r.campaign_id).sort()).toEqual([c, cB].sort())
    expect(all.find((r) => r.campaign_id === cB)).toMatchObject({
      unseen: 1,
      modules: ['inventory'],
    })
    expect(await summary(outsider, null)).toEqual([])
  })

  it('a character handed to someone else takes its rows out of the old tray', async () => {
    await give(bea)
    expect((await list(pb)).rows.length).toBeGreaterThan(0)
    await asSystem()
    await db.query('update public.characters set user_id = null where id = $1', [bea])
    expect((await list(pb)).rows.filter((r) => r.character_id === bea)).toEqual([])
    await asSystem()
    await db.query('update public.characters set user_id = $1 where id = $2', [pb, bea])
  })

  it('the payload guard refuses keys outside the whitelist even for the owner', async () => {
    await asSystem()
    await expect(
      db.query(
        `insert into private.player_news (campaign_id, user_id, character_id, kind, module, payload)
           values ($1, $2, $3, 'gold_changed', 'inventory', '{"delta": 1, "notes": "DM secret"}')`,
        [c, pa, arin],
      ),
    ).rejects.toThrow(/Invalid news payload/)
    await expect(
      db.query(
        `insert into private.player_news (campaign_id, user_id, character_id, kind, module, payload)
           values ($1, $2, $3, 'gold_changed', 'quests', '{"delta": 1}')`,
        [c, pa, arin],
      ),
    ).rejects.toThrow(/Invalid news payload/)
    expect(
      await scalar<boolean>(`select private.news_payload_ok('item_received', $1) result`, [
        json({ items: Array.from({ length: 21 }, () => ({})) }),
      ]),
    ).toBe(false)
  })
})

describe('release gate', () => {
  it('only the owner reads or changes it', async () => {
    const tries: [string, RegExp][] = [
      ['select * from private.news_settings', /permission denied/],
      ['update private.news_settings set visible_from = now()', /permission denied/],
      ['select private.news_visible_from()', /permission denied/],
      ['select * from pre_private.news_settings', /permission denied/],
    ]
    for (const who of [outsider, pa, dm]) {
      await asUser(who)
      for (const [sql, error] of tries) await refused(sql, [], error)
    }
    await asAnon()
    for (const [sql, error] of tries) await refused(sql, [], error)
  })

  it('closed: an empty tray and zero counts although rows exist; opened: only later rows', async () => {
    await give(arin)
    await asSystem()
    await db.exec("update private.news_settings set visible_from = 'infinity'")
    // While closed, nothing is announced and marking counts nothing.
    const quiet = await signalCount(pa)
    await give(arin)
    expect(await signalCount(pa)).toBe(quiet)
    await asUser(pa)
    expect(await scalar('select public.mark_news_seen($1, now()) result', [c])).toBe(0)
    expect(await signalCount(pa)).toBe(quiet)
    expect(
      await scalar<number>(
        'select count(*)::int result from private.player_news where user_id = $1',
        [pa],
      ),
    ).toBeGreaterThan(0)
    expect(await list(pa, c, null, 1)).toEqual({ rows: [], next_before: null })
    expect(await summary(pa)).toEqual([
      { campaign_id: c, unseen: 0, modules: [], cards: 0, latest_at: null },
    ])
    for (const row of await summary(pa, null))
      expect(row).toMatchObject({ unseen: 0, modules: [], cards: 0, latest_at: null })
    await asUser(pa)
    expect((await scalar<{ news: Json[] }>('select public.export_my_data() result')).news).toEqual(
      [],
    )

    await asSystem()
    await db.exec('update private.news_settings set visible_from = now()')
    expect((await list(pa)).rows).toEqual([])
    expect((await summary(pa))[0]).toMatchObject({ unseen: 0, cards: 0 })
    // Rows from before the gate stay out of the marked count after it opens too.
    await asUser(pa)
    expect(await scalar('select public.mark_news_seen($1, now()) result', [c])).toBe(0)
    const granted = await give(arin)
    const rows = (await list(pa)).rows
    expect(rows.map((r) => r.subject_id)).toEqual([granted.item_id])
    expect((await summary(pa))[0]).toMatchObject({ unseen: 1, cards: 1, modules: ['inventory'] })
    await asUser(pa)
    expect(
      (await scalar<{ news: Json[] }>('select public.export_my_data() result')).news,
    ).toHaveLength(1)
  })
})
