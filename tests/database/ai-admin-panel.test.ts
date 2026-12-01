import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-196: the IA tab of Administration reads a month, its log and the declared credit; only the
// server function records refusals, and nobody but a super admin reads any of it.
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

const settle = (id: string, state = 'settled', error: string | null = null) =>
  scalar(settleSql, [id, state, 1000, 200, 0, 0, error, null])
const adminRpcs: [string, unknown[]][] = [
  ['select public.admin_ai_month(null)', []],
  ['select public.admin_ai_log(null)', []],
  ['select public.admin_ai_set_credit(100)', []],
]
const refusedSql = 'select public.ai_refused($1, $2, $3, $4)'
const monthSql = 'select public.admin_ai_month(null) result'

describe('AI admin panel (RYT-196)', () => {
  it('refuses the panel RPCs to anon, outsider, Player, own DM and other DM', async () => {
    for (const who of ['anon', 'outsider', 'player', 'dmA', 'dmB'] as const) {
      if (who === 'anon') await asAnon()
      else await asUser({ outsider, player: playerA, dmA, dmB }[who])
      for (const [sql, args] of adminRpcs) await refused(sql, args)
    }
  })

  it('lets only the server function record refusals, and nobody read them directly', async () => {
    for (const who of ['anon', 'outsider', 'player', 'dmA', 'dmB', 'admin'] as const) {
      if (who === 'anon') await asAnon()
      else await asUser({ outsider, player: playerA, dmA, dmB, admin }[who])
      await refused(refusedSql, [dmA, campaignA, 'forge', 'ai_budget'])
      await refused('select * from private.ai_refusals')
    }
  })

  it('counts refusals per minute, keeps unknown accounts as null and ignores unknown reasons', async () => {
    await asService()
    await db.query(refusedSql, [playerA, campaignA, 'oracle', 'ai_budget'])
    await db.query(refusedSql, [playerA, campaignA, 'oracle', 'ai_budget'])
    await db.query(refusedSql, [randomUUID(), randomUUID(), 'forge', 'forbidden'])
    await db.query(refusedSql, [playerA, campaignA, 'oracle', 'made_up'])
    await db.query(refusedSql, [playerA, campaignA, 'chat', 'ai_rate'])
    await asSystem()
    const rows = (
      await db.query<Json>(
        'select user_id, campaign_id, assistant, reason, count from private.ai_refusals order by reason',
      )
    ).rows
    expect(rows).toEqual([
      {
        user_id: playerA,
        campaign_id: campaignA,
        assistant: 'oracle',
        reason: 'ai_budget',
        count: 2,
      },
      { user_id: null, campaign_id: null, assistant: 'forge', reason: 'forbidden', count: 1 },
    ])
  })

  it('reads a month that matches the ledger, by assistant and by campaign, with its log', async () => {
    await asUser(admin)
    await db.query('select public.admin_ai_set_access($1, $2, 12)', [
      campaignA,
      ['forge', 'oracle'],
    ])
    await db.query('select public.admin_ai_set_access($1, $2, null)', [campaignB, ['importer']])
    await asService()
    const [forge, oracle, failed, open, health] = [1, 2, 3, 4, 5].map(() => randomUUID())
    await scalar(reserveSql, reserve(dmA, campaignA, 'forge', 1000, 500, forge))
    await settle(forge!)
    await scalar(reserveSql, reserve(playerA, campaignA, 'oracle', 1000, 500, oracle))
    await settle(oracle!)
    await scalar(reserveSql, reserve(dmA, campaignA, 'forge', 1000, 500, failed))
    await settle(failed!, 'failed', 'provider_error')
    await scalar(reserveSql, reserve(playerA, campaignA, 'oracle', 1000, 500, open))
    await scalar(reserveSql, reserve(admin, null, 'health', 10, 10, health))
    await settle(health!)

    await asSystem()
    const total = await scalar<string>(
      `select sum(case when state = 'reserved' then reserved_usd else cost_usd end)::text result
         from public.ai_requests where created_at >= private.ai_month_start()`,
    )
    await asUser(admin)
    const month = await scalar<Json>(monthSql)
    expect(Number(month.spent_usd)).toBeCloseTo(Number(total), 6)
    expect(month).toMatchObject({ current: true, enabled: true, requests: 5, failures: 1 })
    expect(Number(month.held_usd)).toBeGreaterThan(0)
    expect(Number(month.refusals)).toBe(3)
    expect(month.tiers).toEqual(['deep', 'fast'])
    const byAssistant = month.by_assistant as Json[]
    expect(byAssistant.map((row) => row.assistant)).toEqual(['forge', 'health', 'oracle'])
    const sum = byAssistant.reduce((acc, row) => acc + Number(row.spent_usd), 0)
    expect(sum).toBeCloseTo(Number(month.spent_usd), 6)
    const campaigns = month.campaigns as Json[]
    expect(campaigns.map((row) => [row.name, row.assistants, Number(row.cap_usd)])).toEqual([
      ['Sunken Coast', ['forge', 'oracle'], 12],
      ['Winter Keep', ['importer'], 30],
    ])
    expect(Number(campaigns[1]!.spent_usd)).toBe(0)
    expect(month.last_check).toMatchObject({ state: 'settled', error: null })
    expect(JSON.stringify(month)).not.toMatch(/test-fast|test-deep|usd_per_mtok/)

    const log = await scalar<Json[]>('select public.admin_ai_log(null) result')
    expect(log.filter((row) => row.type === 'request')).toHaveLength(5)
    const refusal = log.find((row) => row.reason === 'ai_budget')!
    expect(refusal).toMatchObject({
      type: 'refusal',
      state: 'refused',
      count: 2,
      campaign: 'Sunken Coast',
    })
    expect(refusal.email).toBe(emails.get(playerA))
    expect(log.find((row) => row.id === failed)).toMatchObject({
      state: 'failed',
      error: 'provider_error',
      role: 'dm',
    })
    expect(JSON.stringify(log)).not.toMatch(/test-fast|test-deep|prompt/)
  })

  it('reads past months, refuses future ones and audits the declared credit', async () => {
    await asUser(admin)
    const past = await scalar<Json>("select public.admin_ai_month('2026-01-15') result")
    expect(past).toMatchObject({ current: false, requests: 0, refusals: 0 })
    expect(Number(past.spent_usd)).toBe(0)
    expect(await scalar<Json[]>("select public.admin_ai_log('2026-01-01') result")).toEqual([])
    const future = "(now() + interval '2 months')::date"
    await fails(/Invalid request/, `select public.admin_ai_month(${future})`)
    await fails(/Invalid request/, `select public.admin_ai_log(${future})`)

    await fails(/Invalid request/, 'select public.admin_ai_set_credit(-1)')
    await db.query('select public.admin_ai_set_credit(100)')
    expect(Number((await scalar<Json>(monthSql)).provider_credit_usd)).toBe(100)
    await db.query('select public.admin_ai_set_credit(null)')
    const audit = await scalar<Json[]>('select public.admin_audit_log(null, 10) result')
    expect(audit.filter((row) => row.action === 'ai_credit').map((row) => row.detail)).toEqual([
      { provider_credit_usd: null },
      { provider_credit_usd: 100 },
    ])
  })

  it('stamps when the kill switch changes and not when other limits do', async () => {
    await asUser(admin)
    await db.query('select public.admin_ai_set_budget(true, 80, 30, 2, 10)')
    expect((await scalar<Json>(monthSql)).enabled_changed_at).toBeNull()
    await db.query('select public.admin_ai_set_budget(false, 80, 30, 2, 10)')
    const off = await scalar<Json>(monthSql)
    expect(off.enabled).toBe(false)
    expect(off.enabled_changed_at).not.toBeNull()
    expect(off.enabled_changed_by).toBe(emails.get(admin))
    await db.query('select public.admin_ai_set_budget(false, 90, 30, 2, 10)')
    expect((await scalar<Json>(monthSql)).enabled_changed_at).toBe(off.enabled_changed_at)
    await db.query('select public.admin_ai_set_budget(true, 90, 30, 2, 10)')
  })

  it('lets accounts and campaigns with refusals in the same minute be deleted', async () => {
    const first = await user('gone1')
    const second = await user('gone2')
    const owner = await user('gone-dm')
    const doomed = await campaign(owner, 'Doomed Keep')
    await asService()
    for (const who of [first, second])
      await db.query(refusedSql, [who, campaignA, 'oracle', 'ai_disabled'])
    await db.query(refusedSql, [owner, doomed, 'forge', 'ai_disabled'])
    await db.query(refusedSql, [owner, campaignA, 'forge', 'ai_disabled'])
    await asSystem()
    await db.query('delete from auth.users where id = $1', [first])
    await db.query('delete from auth.users where id = $1', [second])
    await db.query('delete from public.campaigns where id = $1', [doomed])
    const left = (
      await db.query<Json>(
        'select user_id, campaign_id from private.ai_refusals where reason = $1 order by user_id',
        ['ai_disabled'],
      )
    ).rows
    expect(left).toEqual([{ user_id: owner, campaign_id: campaignA }])
  })
})
