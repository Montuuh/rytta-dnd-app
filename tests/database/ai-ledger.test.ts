import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-190: the AI ledger. Only the server function (service_role) reserves and settles; super admins
// enable campaigns and set caps; members read their own state; nobody else reaches any of it.
const db = new PGlite()
type Json = Record<string, unknown>

const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}
const asAnon = async () => {
  await db.exec('reset role; set role anon')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const asService = async () => {
  await db.exec('reset role; set role service_role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const scalar = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result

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
async function join(c: string, dm: string, who: string) {
  await asUser(dm)
  const invitation = await scalar<string>('select public.invite_campaign_member($1, $2) result', [
    c,
    emails.get(who),
  ])
  await asUser(who)
  await db.query('select public.respond_campaign_invitation($1, true)', [invitation])
}
const fails = async (pattern: RegExp, sql: string, args: unknown[] = []) =>
  expect(db.query(sql, args)).rejects.toThrow(pattern)
const refused = (sql: string, args: unknown[] = []) =>
  fails(/Forbidden|permission denied/, sql, args)

const reserveSql = 'select public.ai_reserve($1, $2, $3, $4, $5, $6, $7) result'
const reserve = (
  user: string,
  campaignId: string | null,
  assistant: string,
  input = 1000,
  output: number | null = 500,
  id: string = randomUUID(),
) => [id, user, campaignId, assistant, assistant === 'forge' ? 'deep' : 'fast', input, output]
const settleSql = 'select public.ai_settle($1, $2, $3, $4, $5, $6, $7, $8) result'

let admin: string, dmA: string, playerA: string, dmB: string, outsider: string
let campaignA: string, campaignB: string

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
      raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}',
      created_at timestamptz, last_sign_in_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon, service_role;
    grant execute on function auth.uid() to authenticated, anon, service_role;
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

  admin = await user('admin')
  dmA = await user('dma')
  playerA = await user('playera')
  dmB = await user('dmb')
  outsider = await user('outsider')
  campaignA = await campaign(dmA, 'Sunken Coast')
  campaignB = await campaign(dmB, 'Winter Keep')
  await join(campaignA, dmA, playerA)
  await asSystem()
  await db.query('insert into private.super_admins(user_id) values ($1)', [admin])
  // Prices per environment are entered by the owner; these are test values.
  await db.exec(`insert into private.ai_prices (tier, model, input_usd_per_mtok, output_usd_per_mtok,
      cache_write_usd_per_mtok, cache_read_usd_per_mtok, max_output_tokens) values
    ('fast', 'test-fast', 1, 5, 1.25, 0.1, 2000),
    ('deep', 'test-deep', 4, 20, 5, 0.4, 8000)`)
}, 180000)
afterAll(() => db.close())

const adminCalls: [string, unknown[]][] = [
  ['select public.admin_ai_overview()', []],
  ['select public.admin_ai_set_access($1, $2, null)', ['A', ['oracle']]],
  ['select public.admin_ai_set_budget(false, 0, 0, 0, 1)', []],
]
const withCampaign = (args: unknown[]) => args.map((a) => (a === 'A' ? campaignA : a))

describe('AI ledger (RYT-190)', () => {
  it('keeps the ledger RPCs and private tables away from anon, members and super admins', async () => {
    for (const who of ['anon', 'outsider', 'player', 'dmA', 'dmB', 'admin'] as const) {
      if (who === 'anon') await asAnon()
      else await asUser({ outsider, player: playerA, dmA, dmB, admin }[who])
      await refused(reserveSql, reserve(dmA, campaignA, 'forge'))
      await refused(settleSql, [randomUUID(), 'settled', 1, 1, 0, 0, null, null])
      for (const table of ['ai_budget', 'ai_prices', 'ai_access', 'ai_results'])
        await refused(`select * from private.${table}`)
      await refused(
        'insert into public.ai_requests (id, assistant, tier, role, reserved_usd) values ($1, $2, $3, $4, 0)',
        [randomUUID(), 'oracle', 'fast', 'player'],
      )
    }
  })

  it('refuses the admin RPCs to anon, outsider, Player, own DM and other DM', async () => {
    for (const who of ['anon', 'outsider', 'player', 'dmA', 'dmB'] as const) {
      if (who === 'anon') await asAnon()
      else await asUser({ outsider, player: playerA, dmA, dmB }[who])
      for (const [sql, args] of adminCalls) await refused(sql, withCampaign(args))
    }
  })

  it('refuses every assistant before access is granted, and health to anyone but a super admin', async () => {
    await asService()
    await refused(reserveSql, reserve(dmA, campaignA, 'forge'))
    await refused(reserveSql, reserve(playerA, campaignA, 'oracle'))
    await refused(reserveSql, reserve(dmA, null, 'health'))
    await refused(reserveSql, reserve(admin, campaignA, 'health'))
    await refused(reserveSql, reserve(randomUUID(), null, 'health'))
    const ok = await scalar<Json>(reserveSql, reserve(admin, null, 'health', 100, 50))
    expect(ok).toMatchObject({
      status: 'reserved',
      model: 'test-fast',
      role: 'admin',
      max_output_tokens: 50,
    })
  })

  it('lets only super admins import without a campaign (RYT-191, Library)', async () => {
    await asService()
    expect(await scalar<Json>(reserveSql, reserve(admin, null, 'importer', 10, 10))).toMatchObject({
      status: 'reserved',
      role: 'admin',
    })
    for (const who of [dmA, dmB, playerA, outsider]) {
      await refused(reserveSql, reserve(who, null, 'importer', 10, 10))
      await refused(reserveSql, reserve(who, null, 'forge', 10, 10))
    }
    // RYT-192: the Forge drafts Library entries for super admins too; the Oracle never runs
    // without a campaign.
    expect(await scalar<Json>(reserveSql, reserve(admin, null, 'forge', 10, 10))).toMatchObject({
      status: 'reserved',
      role: 'admin',
    })
    await refused(reserveSql, reserve(admin, null, 'oracle', 10, 10))
    // It still counts against the monthly cap.
    await asSystem()
    await db.exec('update private.ai_budget set monthly_cap_usd = 0.01')
    await asService()
    await fails(/ai_budget/, reserveSql, reserve(admin, null, 'importer', 100_000, 2000))
    await asSystem()
    await db.exec('update private.ai_budget set monthly_cap_usd = 90')
    await asService()
    expect(await scalar<string>("select public.ai_model('fast') result")).toBe('test-fast')
    for (const who of ['anon', 'player', 'admin'] as const) {
      if (who === 'anon') await asAnon()
      else await asUser(who === 'player' ? playerA : admin)
      await refused("select public.ai_model('fast')")
    }
  })

  it('enforces campaign access, roles and assistants once a super admin enables a campaign', async () => {
    await asUser(admin)
    await db.query('select public.admin_ai_set_access($1, $2, null)', [
      campaignA,
      ['forge', 'oracle'],
    ])
    await asService()
    const forge = await scalar<Json>(reserveSql, reserve(dmA, campaignA, 'forge'))
    expect(forge).toMatchObject({ status: 'reserved', model: 'test-deep', role: 'dm' })
    // Maximum: 1000 input at the cache-write price (5) plus 500 output at 20, per million.
    expect(Number(forge.reserved_usd)).toBeCloseTo(0.015, 6)
    await refused(reserveSql, reserve(playerA, campaignA, 'forge'))
    await refused(reserveSql, reserve(dmA, campaignA, 'importer'))
    await refused(reserveSql, reserve(dmB, campaignA, 'forge'))
    await refused(reserveSql, reserve(dmB, campaignA, 'oracle'))
    await refused(reserveSql, reserve(outsider, campaignA, 'oracle'))
    await refused(reserveSql, reserve(dmB, campaignB, 'forge'))
    expect(await scalar<Json>(reserveSql, reserve(playerA, campaignA, 'oracle'))).toMatchObject({
      status: 'reserved',
      role: 'player',
    })
    await fails(/Invalid request/, reserveSql, reserve(dmA, campaignA, 'scenes'))
    // RYT-221: a Player streams a Forge draft of an item proposal, and nothing else of the Forge.
    const kindSql = 'select public.ai_reserve($1, $2, $3, $4, $5, $6, $7, $8, $9) result'
    const withKind = (user: string, campaign: string, batch: boolean, kind: string | null) => [
      ...reserve(user, campaign, 'forge'),
      batch,
      kind,
    ]
    expect(
      await scalar<Json>(kindSql, withKind(playerA, campaignA, false, 'proposal')),
    ).toMatchObject({ status: 'reserved', role: 'player', mode: 'stream' })
    await refused(kindSql, withKind(playerA, campaignA, true, 'proposal'))
    await refused(kindSql, withKind(playerA, campaignA, false, 'item'))
    await refused(kindSql, withKind(playerA, campaignA, false, null))
    await refused(kindSql, withKind(dmB, campaignA, false, 'proposal'))
    await refused(kindSql, withKind(outsider, campaignA, false, 'proposal'))
    await refused(kindSql, withKind(playerA, campaignB, false, 'proposal'))
    // RYT-218: the pen holder asks the Forge for a chapter's prose, streamed only.
    expect(
      await scalar<Json>(kindSql, withKind(playerA, campaignA, false, 'chapter-prose')),
    ).toMatchObject({ status: 'reserved', role: 'player', mode: 'stream' })
    await refused(kindSql, withKind(playerA, campaignA, true, 'chapter-prose'))
    await refused(kindSql, withKind(dmB, campaignA, false, 'chapter-prose'))
    await refused(kindSql, withKind(outsider, campaignA, false, 'chapter-prose'))
  })

  it('settles once from token counts, replays a request id and keeps results out of the Oracle', async () => {
    await asService()
    const id = randomUUID()
    await scalar(reserveSql, reserve(dmA, campaignA, 'forge', 1000, 500, id))
    const first = await scalar<Json>(settleSql, [
      id,
      'settled',
      1000,
      200,
      0,
      0,
      null,
      { draft: 'ok' },
    ])
    expect(first).toMatchObject({ state: 'settled', replay: false })
    // 1000 * 4 + 200 * 20 per million.
    expect(Number(first.cost_usd)).toBeCloseTo(0.008, 6)
    const again = await scalar<Json>(settleSql, [id, 'settled', 1, 1, 0, 0, null, null])
    expect(again).toMatchObject({ state: 'settled', replay: true })
    expect(Number(again.cost_usd)).toBeCloseTo(0.008, 6)
    const replay = await scalar<Json>(reserveSql, reserve(dmA, campaignA, 'forge', 1000, 500, id))
    expect(replay).toMatchObject({ status: 'replay', state: 'settled', result: { draft: 'ok' } })
    await refused(reserveSql, reserve(playerA, campaignA, 'forge', 1000, 500, id))

    const oracle = randomUUID()
    await scalar(reserveSql, reserve(playerA, campaignA, 'oracle', 100, 50, oracle))
    await scalar(settleSql, [oracle, 'settled', 100, 50, 0, 0, null, { answer: 'secret' }])
    expect(
      await scalar<Json>(reserveSql, reserve(playerA, campaignA, 'oracle', 100, 50, oracle)),
    ).toMatchObject({
      status: 'replay',
      result: null,
    })
    await fails(/Invalid request/, settleSql, [id, 'reserved', 1, 1, 0, 0, null, null])
  })

  it('refuses over the rate, the Player Oracle cap, the campaign cap and the monthly cap', async () => {
    await asSystem()
    await db.exec('update private.ai_budget set requests_per_minute = 2')
    const rateUser = await user('rate')
    await db.query('insert into private.super_admins(user_id) values ($1)', [rateUser])
    await asService()
    await scalar(reserveSql, reserve(rateUser, null, 'health', 10, 10))
    await scalar(reserveSql, reserve(rateUser, null, 'health', 10, 10))
    await fails(/ai_rate/, reserveSql, reserve(rateUser, null, 'health', 10, 10))
    await asSystem()
    await db.exec('update private.ai_budget set requests_per_minute = 120')

    // Player Oracle cap: 2 USD. 300 000 input at 1.25 plus 2000 output at 5 is 0.385 a request.
    await asService()
    for (let i = 0; i < 2; i++)
      await scalar(reserveSql, reserve(playerA, campaignA, 'oracle', 300000, 2000))
    await asSystem()
    await db.exec('update private.ai_budget set player_oracle_cap_usd = 1')
    await asService()
    await fails(/ai_budget/, reserveSql, reserve(playerA, campaignA, 'oracle', 300000, 2000))
    // The DM of the campaign is not bound by the Player cap.
    await scalar(reserveSql, reserve(dmA, campaignA, 'oracle', 300000, 2000))

    await asUser(admin)
    await db.query('select public.admin_ai_set_access($1, $2, 1.5)', [
      campaignA,
      ['forge', 'oracle'],
    ])
    await asService()
    await fails(/ai_budget/, reserveSql, reserve(dmA, campaignA, 'forge', 50000, 8000))

    await asUser(admin)
    await db.query('select public.admin_ai_set_budget(true, 1.2, 30, 2, 120)')
    await db.query('select public.admin_ai_set_access($1, $2, null)', [
      campaignA,
      ['forge', 'oracle'],
    ])
    await asService()
    await fails(/ai_budget/, reserveSql, reserve(dmA, campaignA, 'forge', 50000, 8000))
    await asUser(admin)
    await db.query('select public.admin_ai_set_budget(true, 90, 30, 2, 120)')
  })

  it('stops every new request with the kill switch and expires stale reservations at their maximum', async () => {
    await asUser(admin)
    await db.query('select public.admin_ai_set_budget(false, 90, 30, 2, 120)')
    await asService()
    await fails(/ai_disabled/, reserveSql, reserve(admin, null, 'health', 10, 10))
    await fails(/ai_disabled/, reserveSql, reserve(dmA, campaignA, 'forge'))
    await asUser(admin)
    await db.query('select public.admin_ai_set_budget(true, 90, 30, 2, 120)')

    await asService()
    const stale = randomUUID()
    await scalar(reserveSql, reserve(dmA, campaignA, 'forge', 1000, 500, stale))
    await asSystem()
    await db.query(
      "update public.ai_requests set created_at = now() - interval '11 minutes' where id = $1",
      [stale],
    )
    await asService()
    await scalar(reserveSql, reserve(admin, null, 'health', 10, 10))
    await asSystem()
    const row = (
      await db.query<{ state: string; cost_usd: string; reserved_usd: string }>(
        'select state, cost_usd, reserved_usd from public.ai_requests where id = $1',
        [stale],
      )
    ).rows[0]!
    expect(row.state).toBe('expired')
    expect(Number(row.cost_usd)).toBe(Number(row.reserved_usd))
  })

  it('treats open admin access as DM, ignores inactive members and refuses ledger writes', async () => {
    await asUser(admin)
    await db.query('select public.admin_enter_campaign($1)', [campaignA])
    await asService()
    expect(
      await scalar<Json>(reserveSql, reserve(admin, campaignA, 'forge', 10, 10)),
    ).toMatchObject({
      role: 'dm',
    })
    await asUser(admin)
    await db.query('select public.admin_exit_campaign($1)', [campaignA])
    await asService()
    await refused(reserveSql, reserve(admin, campaignA, 'forge', 10, 10))

    await asSystem()
    await db.query('update public.campaign_members set active = false where user_id = $1', [
      playerA,
    ])
    await asService()
    await refused(reserveSql, reserve(playerA, campaignA, 'oracle', 10, 10))
    await asSystem()
    await db.query('update public.campaign_members set active = true where user_id = $1', [playerA])

    for (const who of [playerA, dmA, admin]) {
      await asUser(who)
      await refused('update public.ai_requests set cost_usd = 0')
      await refused('delete from public.ai_requests')
    }
  })

  it('honours only access granted in its own environment and caps PRE at 10 USD', async () => {
    await asSystem()
    // A PRE refresh copies production rows, which keep granted_in 'public.'.
    await db.query("update private.ai_access set granted_in = 'pre.' where campaign_id = $1", [
      campaignA,
    ])
    await asService()
    await refused(reserveSql, reserve(dmA, campaignA, 'forge', 10, 10))
    await asSystem()
    await db.query("update private.ai_access set granted_in = 'public.' where campaign_id = $1", [
      campaignA,
    ])
    const remapped = await scalar<string>(
      "select pre_admin.remap(pg_get_functiondef('private.ai_environment()'::regprocedure)) result",
    )
    expect(remapped).toContain("'pre.'::text")
    expect(remapped).not.toContain("'public.'")
    const cap = await scalar<string>(
      "select pre_admin.remap(pg_get_functiondef('private.ai_cap(numeric)'::regprocedure)) result",
    )
    expect(cap).toContain('pre_private.ai_environment()')
    expect(cap).toContain("'pre.'")
  })

  it('shows members their own rows, DMs the campaign total and the panel the ledger total', async () => {
    await asUser(playerA)
    const mine = await db.query<{ user_id: string }>('select user_id from public.ai_requests')
    expect(mine.rows.length).toBeGreaterThan(0)
    expect(mine.rows.every((r) => r.user_id === playerA)).toBe(true)
    expect(await scalar<Json>('select public.ai_my_status($1) result', [campaignA])).toMatchObject({
      assistants: ['forge', 'oracle'],
      campaign_spent_usd: null,
      campaign_cap_usd: null,
    })
    await asUser(dmA)
    const dmRows = await db.query<{ user_id: string }>('select user_id from public.ai_requests')
    expect(new Set(dmRows.rows.map((r) => r.user_id))).toEqual(new Set([dmA]))
    const dmStatus = await scalar<Json>('select public.ai_my_status($1) result', [campaignA])
    expect(dmStatus).toMatchObject({ assistants: ['forge', 'oracle'], oracle_remaining_usd: null })
    await asSystem()
    const campaignTotal = await scalar<string>(
      "select sum(case when state = 'reserved' then reserved_usd else cost_usd end) result from public.ai_requests where campaign_id = $1",
      [campaignA],
    )
    expect(Number(dmStatus.campaign_spent_usd)).toBeCloseTo(Number(campaignTotal), 6)
    for (const who of [dmB, outsider]) {
      await asUser(who)
      expect(
        (await db.query('select 1 from public.ai_requests where campaign_id = $1', [campaignA]))
          .rows,
      ).toEqual([])
      await refused('select public.ai_my_status($1)', [campaignA])
    }
    await asAnon()
    await refused('select * from public.ai_requests')
    await refused('select public.ai_my_status($1)', [campaignA])

    await asUser(admin)
    const overview = await scalar<Json>('select public.admin_ai_overview() result')
    await asSystem()
    const total = await scalar<string>(
      "select sum(case when state = 'reserved' then reserved_usd else cost_usd end) result from public.ai_requests",
    )
    expect(Number(overview.spent_usd)).toBeCloseTo(Number(total), 6)
    expect(JSON.stringify(overview)).not.toMatch(/test-fast|test-deep/)
    expect(overview.campaigns).toEqual([
      expect.objectContaining({ campaign_id: campaignA, assistants: ['forge', 'oracle'] }),
    ])
    const audit = await db.query<{ action: string }>(
      "select action from private.admin_audit where action in ('ai_access', 'ai_budget')",
    )
    expect(new Set(audit.rows.map((r) => r.action))).toEqual(new Set(['ai_access', 'ai_budget']))
  })
  it('runs batch jobs at half price with a long expiry, a kept result and a DM-only job list (RYT-195)', async () => {
    const batchSql = 'select public.ai_reserve($1, $2, $3, $4, $5, $6, $7, $8, $9) result'
    await asService()
    const job = randomUUID()
    const reserved = await scalar<Json>(batchSql, [
      job,
      dmA,
      campaignA,
      'forge',
      'deep',
      1000,
      500,
      true,
      'adventure',
    ])
    expect(reserved).toMatchObject({ status: 'reserved', mode: 'batch' })
    // Half of 1000 at 5 plus 500 at 20, per million.
    expect(Number(reserved.reserved_usd)).toBeCloseTo(0.0075, 6)
    await fails(/Invalid request/, batchSql, [
      randomUUID(),
      playerA,
      campaignA,
      'oracle',
      'fast',
      10,
      10,
      true,
      null,
    ])
    await fails(/Invalid request/, batchSql, [
      randomUUID(),
      dmA,
      campaignA,
      'forge',
      'deep',
      10,
      10,
      true,
      'Bad Kind',
    ])
    await db.query('select public.ai_job_attach($1, $2)', [job, 'msgbatch_01abc'])
    await fails(/Not found/, 'select public.ai_job_attach($1, $2)', [job, 'msgbatch_other'])
    await fails(/Invalid request/, 'select public.ai_job_attach($1, $2)', [job, 'bad id!'])
    expect(await scalar<Json>('select public.ai_job($1) result', [job])).toMatchObject({
      batch_id: 'msgbatch_01abc',
      state: 'reserved',
      kind: 'adventure',
      user_id: dmA,
    })

    // A batch reservation outlives the ten minutes of a streamed one.
    await asSystem()
    await db.query(
      "update public.ai_requests set created_at = now() - interval '2 hours' where id = $1",
      [job],
    )
    await asService()
    await scalar(reserveSql, reserve(admin, null, 'health', 10, 10))
    expect(await scalar<Json>('select public.ai_job($1) result', [job])).toMatchObject({
      state: 'reserved',
    })

    const settled = await scalar<Json>(settleSql, [
      job,
      'settled',
      1000,
      200,
      0,
      0,
      null,
      { title: 'Arc' },
    ])
    // Half of 1000 * 4 + 200 * 20 per million.
    expect(Number(settled.cost_usd)).toBeCloseTo(0.004, 6)
    expect(await scalar<Json>('select public.ai_job($1) result', [job])).toMatchObject({
      state: 'settled',
      result: { title: 'Arc' },
    })
    await asSystem()
    const kept = await scalar<string>(
      "select (expires_at > now() + interval '6 days')::text result from private.ai_results where request_id = $1",
      [job],
    )
    expect(kept).toBe('true')

    await asUser(dmA)
    const jobs = await scalar<Json[]>('select public.ai_my_jobs($1) result', [campaignA])
    expect(jobs).toEqual([
      expect.objectContaining({ id: job, kind: 'adventure', state: 'settled', has_result: true }),
    ])
    expect(JSON.stringify(jobs)).not.toContain('Arc')
    for (const who of [playerA, dmB, outsider]) {
      await asUser(who)
      await refused('select public.ai_my_jobs($1)', [campaignA])
      expect(await scalar<Json[]>('select public.ai_my_jobs(null) result')).toEqual([])
    }
    await asAnon()
    await refused('select public.ai_my_jobs($1)', [campaignA])
    for (const who of ['anon', 'player', 'dmA', 'admin'] as const) {
      if (who === 'anon') await asAnon()
      else await asUser({ player: playerA, dmA, admin }[who])
      await refused('select public.ai_job_attach($1, $2)', [job, 'msgbatch_x'])
      await refused('select public.ai_job($1)', [job])
      await refused(batchSql, [randomUUID(), dmA, campaignA, 'forge', 'deep', 10, 10, true, null])
    }

    // A super admin's Library job lists only to them.
    await asService()
    const library = randomUUID()
    await scalar(batchSql, [library, admin, null, 'importer', 'fast', 10, 10, true, 'import'])
    await asUser(admin)
    expect(await scalar<Json[]>('select public.ai_my_jobs(null) result')).toEqual([
      expect.objectContaining({ id: library, kind: 'import', state: 'reserved' }),
    ])
    await asUser(dmA)
    expect(await scalar<Json[]>('select public.ai_my_jobs(null) result')).toEqual([])
  })
})
