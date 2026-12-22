import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-245: joining a table by link, QR or table code. The DM approves each entry; a wrong code
// answers 'unknown' so the failed attempt commits and the rate limit counts it.
const migration = '20270212120000_table_join.sql'
const db = new PGlite()
const schemas = ['public', 'pre'] as const
type Schema = (typeof schemas)[number]
type Json = Record<string, unknown>
type Code = { code: string; expires_at: string; generation: number }
type Preview = Json & {
  status: string
  campaign_id?: string
  campaign_name?: string
  dm_names?: string[]
  member_names?: string[]
  member_count?: number
  request_id?: string | null
  invitation_id?: string | null
}
type Result = { status: string; campaign_id: string | null; request_id: string | null }

const priv = (s: Schema) => (s === 'public' ? 'private' : 'pre_private')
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
const rows = async <T = Json>(sql: string, args: unknown[] = []) =>
  (await db.query<T>(sql, args)).rows
async function refused(sql: string, args: unknown[] = [], pattern = /Forbidden/) {
  await expect(db.query(sql, args)).rejects.toThrow(pattern)
}

const emails = new Map<string, string>()
const usernames = new Map<string, string>()
/** An account with a confirmed email, an Auth full name and, when given, a Rytta username in both
    environments (made unique with part of the id). */
async function user(label: string, name: string | null = null, username: string | null = null) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await asSystem()
  await db.query(
    'insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data, created_at) values ($1, $2, now(), $3, now())',
    [id, emails.get(id), JSON.stringify(name ? { full_name: name } : {})],
  )
  if (username) {
    usernames.set(id, `${username}_${id.slice(0, 6)}`)
    for (const s of schemas)
      await db.query(`insert into ${s}.profiles(user_id, username) values ($1, $2)`, [
        id,
        usernames.get(id),
      ])
  }
  return id
}
const handle = (id: string) => usernames.get(id)!
const wrongCode = (right: string) => (right.startsWith('2') ? '333333' : '222222')

function api(s: Schema) {
  return {
    campaign: async (dm: string, name: string) => {
      await asUser(dm)
      return scalar<string>(`select ${s}.create_campaign($1) result`, [name])
    },
    invite: async (c: string, dm: string, email: string) => {
      await asUser(dm)
      return scalar<string>(`select ${s}.invite_campaign_member($1, $2) result`, [c, email])
    },
    join: async (c: string, dm: string, who: string) => {
      await asUser(dm)
      const invitation = await scalar<string>(`select ${s}.invite_campaign_member($1, $2) result`, [
        c,
        emails.get(who),
      ])
      await asUser(who)
      await db.query(`select ${s}.respond_campaign_invitation($1, true)`, [invitation])
    },
    ensure: (c: string) =>
      scalar<Code>(`select to_jsonb(x) result from ${s}.ensure_campaign_join_code($1) x`, [c]),
    renew: (c: string, generation: number | null) =>
      scalar<Code>(`select to_jsonb(x) result from ${s}.renew_campaign_join_code($1, $2) x`, [
        c,
        generation,
      ]),
    preview: (code: string) =>
      scalar<Preview>(`select ${s}.preview_campaign_join($1) result`, [code]),
    request: (code: string) =>
      scalar<Result>(`select ${s}.request_campaign_join($1) result`, [code]),
    withdraw: (id: string) => db.query(`select ${s}.withdraw_campaign_join($1)`, [id]),
    mine: () => rows<Json>(`select * from ${s}.my_join_requests()`),
    list: (c: string, recent = false) =>
      rows<Json>(`select * from ${s}.list_campaign_join_requests($1, $2)`, [c, recent]),
    decide: (id: string, accept: boolean) =>
      scalar<Json>(`select ${s}.decide_campaign_join($1, $2) result`, [id, accept]),
    decideAll: (c: string) => scalar<Json>(`select ${s}.decide_all_campaign_joins($1) result`, [c]),
    role: async (c: string, who: string) => {
      await asSystem()
      return (
        await rows<{ role: string; active: boolean }>(
          `select role, active from ${s}.campaign_members where campaign_id = $1 and user_id = $2`,
          [c, who],
        )
      )[0]
    },
    signals: () =>
      rows<Json>(
        `select request_id, campaign_id, user_id, status, revision::int revision from ${s}.join_request_signals`,
      ),
    quota: async (key: string, value: number) => {
      await asSystem()
      const before = await scalar<number>(
        `select max_count result from ${priv(s)}.quota_limits where quota = $1`,
        [key],
      )
      await db.query(`update ${priv(s)}.quota_limits set max_count = $2 where quota = $1`, [
        key,
        value,
      ])
      return before
    },
  }
}

/** A table with its DM and one Player, a second table with another DM, and an outsider. */
async function table(s: Schema) {
  const a = api(s)
  const dm = await user('dm', 'Enric Koka', 'Koka')
  const player = await user('player', 'Ana Vale', 'Ana')
  const dmB = await user('dmb', 'Other DM')
  const outsider = await user('outsider', 'Bo')
  const c = await a.campaign(dm, 'Eryndor')
  const b = await a.campaign(dmB, 'Winter Keep')
  await a.join(c, dm, player)
  await asUser(dm)
  const code = await a.ensure(c)
  return { a, s, dm, player, dmB, outsider, c, b, code }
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
}, 240000)
afterAll(() => db.close())

describe('anonymous callers', () => {
  it.each(schemas)('%s: execute no join RPC and read no signal', async (s) => {
    const t = await table(s)
    await asAnon()
    for (const sql of [
      `select * from ${s}.ensure_campaign_join_code('${t.c}')`,
      `select * from ${s}.renew_campaign_join_code('${t.c}', 1)`,
      `select ${s}.preview_campaign_join('${t.code.code}')`,
      `select ${s}.request_campaign_join('${t.code.code}')`,
      `select ${s}.withdraw_campaign_join('${t.c}')`,
      `select * from ${s}.my_join_requests()`,
      `select * from ${s}.list_campaign_join_requests('${t.c}', true)`,
      `select ${s}.decide_campaign_join('${t.c}', true)`,
      `select ${s}.decide_all_campaign_joins('${t.c}')`,
      `select * from ${s}.join_request_signals`,
      `select * from ${priv(s)}.campaign_join_codes`,
    ])
      await refused(sql, [], /permission denied/)
  })
})

describe.each(schemas)('%s: the table code', (s) => {
  it('is issued once to the DM, in the code alphabet, and kept on repeat', async () => {
    const t = await table(s)
    expect(t.code.code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/)
    expect(t.code.generation).toBe(1)
    expect(Date.parse(t.code.expires_at) - Date.now()).toBeGreaterThan(6.9 * 86400000)
    await asUser(t.dm)
    expect(await t.a.ensure(t.c)).toEqual(t.code)
  })

  it('is refused to Players, outsiders, removed DMs and DMs of another table', async () => {
    const t = await table(s)
    const coDm = await user('codm', 'Co')
    await t.a.join(t.c, t.dm, coDm)
    await asUser(t.dm)
    await db.query(`select ${s}.change_campaign_member($1, $2, 'dm')`, [t.c, coDm])
    await db.query(`select ${s}.change_campaign_member($1, $2, null)`, [t.c, coDm])
    for (const who of [t.player, t.outsider, t.dmB, coDm]) {
      await asUser(who)
      await refused(`select * from ${s}.ensure_campaign_join_code($1)`, [t.c])
      await refused(`select * from ${s}.renew_campaign_join_code($1, 1)`, [t.c])
      await refused(`select * from ${s}.list_campaign_join_requests($1, true)`, [t.c])
      await refused(`select ${s}.decide_all_campaign_joins($1)`, [t.c])
    }
    await asUser(t.dm)
    expect((await t.a.ensure(t.c)).generation).toBe(1)
  })

  it('renews once on a double tap; the previous code reads unknown and waiting requests stay', async () => {
    const t = await table(s)
    await asUser(t.outsider)
    const waiting = await t.a.request(t.code.code)
    await asUser(t.dm)
    const renewed = await t.a.renew(t.c, 1)
    expect(renewed.generation).toBe(2)
    expect(renewed.code).not.toBe(t.code.code)
    expect(await t.a.renew(t.c, 1)).toEqual(renewed)
    await refused(`select * from ${s}.renew_campaign_join_code($1, null)`, [t.c], /Invalid request/)
    expect((await t.a.list(t.c)).map((r) => r.id)).toEqual([waiting.request_id])
    const stranger = await user('stranger')
    await asUser(stranger)
    expect(await t.a.preview(t.code.code)).toEqual({ status: 'unknown' })
    expect(await t.a.request(t.code.code)).toEqual({
      status: 'unknown',
      campaign_id: null,
      request_id: null,
    })
    expect((await t.a.preview(renewed.code)).status).toBe('open')
  })

  it('expires after 7 days: the old code reads unknown and ensure issues a new one', async () => {
    const t = await table(s)
    await asSystem()
    await db.query(
      `update ${priv(s)}.campaign_join_codes set created_at = now() - interval '8 days',
        expires_at = now() - interval '1 day' where campaign_id = $1`,
      [t.c],
    )
    await asUser(t.outsider)
    expect((await t.a.preview(t.code.code)).status).toBe('unknown')
    await asUser(t.dm)
    const fresh = await t.a.ensure(t.c)
    expect(fresh.generation).toBe(2)
    expect(fresh.code).not.toBe(t.code.code)
  })
})

describe.each(schemas)('%s: preview', (s) => {
  it('shows the table, its DM and members by username, never the Auth name or email', async () => {
    const t = await table(s)
    const nameless = await user('nameless')
    // An Auth full name without a username is counted, not named.
    const googleOnly = await user('google', 'Real Person Name')
    await t.a.join(t.c, t.dm, nameless)
    await t.a.join(t.c, t.dm, googleOnly)
    await asUser(t.outsider)
    const preview = await t.a.preview(
      ` ${t.code.code.slice(0, 3).toLowerCase()}-${t.code.code.slice(3)} `,
    )
    expect(preview).toEqual({
      status: 'open',
      campaign_id: t.c,
      campaign_name: 'Eryndor',
      dm_names: [handle(t.dm)],
      member_names: [handle(t.player)],
      member_count: 4,
      request_id: null,
      invitation_id: null,
    })
    for (const hidden of ['@', 'Enric Koka', 'Ana Vale', 'Real Person'])
      expect(JSON.stringify(preview)).not.toContain(hidden)
    for (const who of [t.player, t.dm]) {
      await asUser(who)
      expect((await t.a.preview(t.code.code)).status).toBe('member')
    }
  })

  it('lists at most two DMs and five Players', async () => {
    const t = await table(s)
    const players: string[] = []
    for (const n of [2, 3, 4, 5, 6]) {
      players.push(await user(`p${n}`, `Player ${n}`, `Player${n}`))
      await t.a.join(t.c, t.dm, players.at(-1)!)
    }
    const coDm = await user('codm', 'Second DM', 'SecondDm')
    const third = await user('thirddm', 'Third DM', 'ThirdDm')
    for (const who of [coDm, third]) {
      await t.a.join(t.c, t.dm, who)
      await asUser(t.dm)
      await db.query(`select ${s}.change_campaign_member($1, $2, 'dm')`, [t.c, who])
    }
    await asUser(t.outsider)
    const preview = await t.a.preview(t.code.code)
    expect(preview.dm_names).toEqual([handle(t.dm), handle(coDm)])
    expect(preview.member_names).toEqual([t.player, ...players.slice(0, 4)].map(handle))
    expect(preview.member_count).toBe(9)
  })

  it('refuses a read-only transaction with one answer for a right, a wrong and a bad code', async () => {
    const t = await table(s)
    await asUser(t.outsider)
    const answers: string[] = []
    for (const fn of ['preview_campaign_join', 'request_campaign_join'])
      for (const code of [t.code.code, wrongCode(t.code.code), 'bad']) {
        // PostgREST runs GET /rpc calls in a read-only transaction.
        await db.exec('begin read only')
        try {
          await db.query(`select ${s}.${fn}($1)`, [code])
          answers.push('answered')
        } catch (error) {
          answers.push((error as Error).message)
        } finally {
          await db.exec('rollback')
        }
      }
    expect(answers).toEqual(Array(6).fill('Invalid request'))
    // Out of read-only mode, a wrong code is counted and a right one is recorded as matched.
    expect((await t.a.preview(wrongCode(t.code.code))).status).toBe('unknown')
    expect((await t.a.request(wrongCode(t.code.code))).status).toBe('unknown')
    expect((await t.a.request(t.code.code)).status).toBe('pending')
    await asSystem()
    expect(
      await rows(
        `select matched, count(*)::int n from ${priv(s)}.join_code_attempts where user_id = $1
          group by 1 order by 1`,
        [t.outsider],
      ),
    ).toEqual([
      { matched: false, n: 2 },
      { matched: true, n: 1 },
    ])
  })

  it('needs a confirmed email and a well-formed code (not counted)', async () => {
    const t = await table(s)
    const unconfirmed = randomUUID()
    await asSystem()
    await db.query('insert into auth.users(id, email) values ($1, $2)', [
      unconfirmed,
      'unconfirmed@example.com',
    ])
    await asUser(unconfirmed)
    await refused(`select ${s}.preview_campaign_join($1)`, [t.code.code])
    await refused(`select ${s}.request_campaign_join($1)`, [t.code.code])
    await asUser(t.outsider)
    for (const bad of ['', 'ABC', 'K7M2QX0', 'O0O0O0', 'I1L1U1', 'x'.repeat(40)])
      await refused(`select ${s}.preview_campaign_join($1)`, [bad], /Invalid code/)
    await refused(`select ${s}.request_campaign_join(null)`, [], /Invalid code/)
    await asSystem()
    expect(
      await scalar<number>(
        `select count(*)::int result from ${priv(s)}.join_code_attempts where user_id = $1`,
        [t.outsider],
      ),
    ).toBe(0)
  })
})

describe.each(schemas)('%s: asking and deciding', (s) => {
  it('lets the DM accept a request as Player, with signals only for the two of them', async () => {
    const t = await table(s)
    await asUser(t.outsider)
    const asked = await t.a.request(t.code.code)
    expect(asked).toEqual({ status: 'pending', campaign_id: t.c, request_id: expect.any(String) })
    expect(await t.a.request(t.code.code)).toEqual(asked)
    expect((await t.a.preview(t.code.code)).request_id).toBe(asked.request_id)
    expect(await t.a.mine()).toEqual([
      expect.objectContaining({
        id: asked.request_id,
        campaign_name: 'Eryndor',
        status: 'pending',
      }),
    ])
    expect(await t.a.signals()).toEqual([
      {
        request_id: asked.request_id,
        campaign_id: t.c,
        user_id: t.outsider,
        status: 'pending',
        revision: 1,
      },
    ])
    for (const who of [t.player, t.dmB]) {
      await asUser(who)
      expect(await t.a.signals()).toEqual([])
    }
    // An OAuth token without the MCP server key reads no signal.
    await asUser(t.outsider)
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: t.outsider, client_id: 'some-ai-app' }),
    ])
    expect(await t.a.signals()).toEqual([])
    await asUser(t.dm)
    expect(await t.a.list(t.c)).toEqual([
      {
        id: asked.request_id,
        user_id: t.outsider,
        display_name: 'Bo',
        email: emails.get(t.outsider),
        status: 'pending',
        created_at: expect.any(Date),
        decided_at: null,
      },
    ])
    expect(await t.a.signals()).toHaveLength(1)
    for (const who of [t.player, t.dmB, t.outsider]) {
      await asUser(who)
      await refused(`select ${s}.decide_campaign_join($1, true)`, [asked.request_id])
    }
    await asUser(t.dm)
    const outcome = { status: 'accepted', campaign_id: t.c, user_id: t.outsider }
    expect(await t.a.decide(asked.request_id!, true)).toEqual(outcome)
    expect(await t.a.decide(asked.request_id!, true)).toEqual(outcome)
    await refused(
      `select ${s}.decide_campaign_join($1, false)`,
      [asked.request_id],
      /Request unavailable/,
    )
    await refused(
      `select ${s}.decide_campaign_join($1, true)`,
      [randomUUID()],
      /Request unavailable/,
    )
    expect(await t.a.role(t.c, t.outsider)).toEqual({ role: 'player', active: true })
    await asUser(t.dm)
    expect(await t.a.list(t.c)).toEqual([])
    expect((await t.a.list(t.c, true)).map((r) => r.status)).toEqual(['accepted'])
    await asUser(t.outsider)
    expect(await t.a.signals()).toEqual([
      expect.objectContaining({ status: 'accepted', revision: 2 }),
    ])
    expect((await t.a.mine()).map((r) => r.status)).toEqual(['accepted'])
    expect(await t.a.request(t.code.code)).toEqual({
      status: 'member',
      campaign_id: t.c,
      request_id: null,
    })
  })

  it('keeps the DM who asks to join his own table a DM, writing nothing', async () => {
    const t = await table(s)
    await asUser(t.dm)
    expect(await t.a.request(t.code.code)).toEqual({
      status: 'member',
      campaign_id: t.c,
      request_id: null,
    })
    await asUser(t.player)
    expect((await t.a.request(t.code.code)).status).toBe('member')
    expect(await t.a.role(t.c, t.dm)).toEqual({ role: 'dm', active: true })
    expect(await t.a.role(t.c, t.player)).toEqual({ role: 'player', active: true })
    expect(
      await scalar<number>(
        `select count(*)::int result from ${priv(s)}.campaign_join_requests where campaign_id = $1`,
        [t.c],
      ),
    ).toBe(0)
  })

  it('refuses a DM of another table and holds a refusal until the code is renewed', async () => {
    const t = await table(s)
    await asUser(t.outsider)
    const asked = await t.a.request(t.code.code)
    await asUser(t.dmB)
    await refused(`select ${s}.decide_campaign_join($1, false)`, [asked.request_id])
    await refused(`select * from ${s}.renew_campaign_join_code($1, 1)`, [t.c])
    await asUser(t.dm)
    expect(await t.a.decide(asked.request_id!, false)).toEqual({
      status: 'refused',
      campaign_id: t.c,
      user_id: t.outsider,
    })
    await refused(
      `select ${s}.decide_campaign_join($1, true)`,
      [asked.request_id],
      /Request unavailable/,
    )
    await asUser(t.outsider)
    expect((await t.a.preview(t.code.code)).status).toBe('refused')
    expect(await t.a.request(t.code.code)).toEqual({
      status: 'refused',
      campaign_id: t.c,
      request_id: null,
    })
    expect((await t.a.mine()).map((r) => r.status)).toEqual(['refused'])
    expect(await t.a.role(t.c, t.outsider)).toBeUndefined()
    await asUser(t.dm)
    const renewed = await t.a.renew(t.c, 1)
    await asUser(t.outsider)
    expect((await t.a.request(t.code.code)).status).toBe('unknown')
    expect((await t.a.request(renewed.code)).status).toBe('pending')
  })

  it('lets the requester withdraw; nobody else, and a decided request stays', async () => {
    const t = await table(s)
    await asUser(t.outsider)
    const asked = await t.a.request(t.code.code)
    for (const who of [t.dm, t.player, t.dmB]) {
      await asUser(who)
      await refused(
        `select ${s}.withdraw_campaign_join($1)`,
        [asked.request_id],
        /Request unavailable/,
      )
    }
    await asUser(t.outsider)
    await t.a.withdraw(asked.request_id!)
    await t.a.withdraw(asked.request_id!)
    expect(await t.a.mine()).toEqual([])
    expect(await t.a.signals()).toEqual([
      expect.objectContaining({ status: 'withdrawn', revision: 2 }),
    ])
    await asUser(t.dm)
    expect(await t.a.list(t.c)).toEqual([])
    await refused(
      `select ${s}.decide_campaign_join($1, true)`,
      [asked.request_id],
      /Request unavailable/,
    )
    await asUser(t.outsider)
    const again = await t.a.request(t.code.code)
    expect(again.request_id).not.toBe(asked.request_id)
    await asUser(t.dm)
    await t.a.decide(again.request_id!, true)
    await asUser(t.outsider)
    await t.a.withdraw(again.request_id!)
    expect(await t.a.role(t.c, t.outsider)).toEqual({ role: 'player', active: true })
  })

  it('lapses a request after 48 hours', async () => {
    const t = await table(s)
    await asUser(t.outsider)
    const asked = await t.a.request(t.code.code)
    await asSystem()
    await db.query(
      `update ${priv(s)}.campaign_join_requests set created_at = now() - interval '49 hours',
        expires_at = now() - interval '1 hour' where id = $1`,
      [asked.request_id],
    )
    await asUser(t.outsider)
    expect((await t.a.mine()).map((r) => r.status)).toEqual(['lapsed'])
    expect((await t.a.preview(t.code.code)).status).toBe('open')
    await asUser(t.dm)
    expect(await t.a.list(t.c)).toEqual([])
    await refused(
      `select ${s}.decide_campaign_join($1, true)`,
      [asked.request_id],
      /Request unavailable/,
    )
    await asUser(t.outsider)
    const again = await t.a.request(t.code.code)
    expect(again.request_id).not.toBe(asked.request_id)
    await asSystem()
    expect(
      await rows(`select status from ${priv(s)}.campaign_join_requests where id = $1`, [
        asked.request_id,
      ]),
    ).toEqual([{ status: 'lapsed' }])
  })

  it('lets a removed member ask again and comes back as Player', async () => {
    const t = await table(s)
    const coDm = await user('codm', 'Co')
    await t.a.join(t.c, t.dm, coDm)
    await asUser(t.dm)
    await db.query(`select ${s}.change_campaign_member($1, $2, 'dm')`, [t.c, coDm])
    await db.query(`select ${s}.change_campaign_member($1, $2, null)`, [t.c, coDm])
    await db.query(`select ${s}.change_campaign_member($1, $2, null)`, [t.c, t.player])
    const ids: string[] = []
    for (const who of [coDm, t.player]) {
      await asUser(who)
      const asked = await t.a.request(t.code.code)
      expect(asked.status).toBe('pending')
      ids.push(asked.request_id!)
    }
    await asUser(t.dm)
    for (const id of ids) await t.a.decide(id, true)
    expect(await t.a.role(t.c, coDm)).toEqual({ role: 'player', active: true })
    expect(await t.a.role(t.c, t.player)).toEqual({ role: 'player', active: true })
  })

  it('lets a holder of a pending email invitation in at once', async () => {
    const t = await table(s)
    const invited = await user('invited', 'Invited')
    const claimer = await user('claimer', 'Claimer')
    const invitation = await t.a.invite(t.c, t.dm, emails.get(invited)!)
    await asUser(t.dm)
    const arin = await scalar<string>(`select ${s}.create_character($1, 'Arin') result`, [t.c])
    const claim = await scalar<string>(`select ${s}.invite_character_player($1, $2, $3) result`, [
      t.c,
      arin,
      emails.get(claimer),
    ])
    for (const [who, id] of [
      [invited, invitation],
      [claimer, claim],
    ] as const) {
      await asUser(who)
      expect(await t.a.preview(t.code.code)).toMatchObject({ status: 'invited', invitation_id: id })
      expect(await t.a.request(t.code.code)).toEqual({
        status: 'member',
        campaign_id: t.c,
        request_id: null,
      })
      expect(await t.a.role(t.c, who)).toEqual({ role: 'player', active: true })
    }
    // The character invitation stays pending, to be claimed by the new member.
    expect(
      await rows(
        `select id, status from ${s}.campaign_invitations where id in ($1, $2) order by status`,
        [invitation, claim],
      ),
    ).toEqual([
      { id: invitation, status: 'accepted' },
      { id: claim, status: 'pending' },
    ])
  })

  it('revokes the membership invitation of someone the DM lets in', async () => {
    const t = await table(s)
    await asUser(t.outsider)
    const asked = await t.a.request(t.code.code)
    const invitation = await t.a.invite(t.c, t.dm, emails.get(t.outsider)!)
    await asUser(t.dm)
    await t.a.decide(asked.request_id!, true)
    await asSystem()
    expect(
      await rows(`select status from ${s}.campaign_invitations where id = $1`, [invitation]),
    ).toEqual([{ status: 'revoked' }])
  })

  it('refuses requests and decisions of a super admin through admin access', async () => {
    const t = await table(s)
    const admin = await user('admin', 'Admin')
    await asSystem()
    await db.query(`insert into ${priv(s)}.super_admins(user_id) values ($1)`, [admin])
    await asUser(t.outsider)
    const asked = await t.a.request(t.code.code)
    await asUser(admin)
    await db.query(`select ${s}.admin_enter_campaign($1)`, [t.c])
    await refused(`select * from ${s}.ensure_campaign_join_code($1)`, [t.c])
    await refused(`select * from ${s}.renew_campaign_join_code($1, 1)`, [t.c])
    await refused(`select ${s}.decide_campaign_join($1, true)`, [asked.request_id])
    await refused(`select ${s}.decide_all_campaign_joins($1)`, [t.c])
    await refused(`select ${s}.preview_campaign_join($1)`, [t.code.code])
    await refused(`select ${s}.request_campaign_join($1)`, [t.code.code])
    expect((await t.a.list(t.c)).map((r) => r.id)).toEqual([asked.request_id])
    expect(await t.a.role(t.c, admin)).toBeUndefined()
  })
})

describe.each(schemas)('%s: limits', (s) => {
  it('counts wrong codes, keeps them after unknown and refuses the 11th even with the right code', async () => {
    const t = await table(s)
    await asUser(t.outsider)
    for (let n = 0; n < 10; n++) {
      const wrong = wrongCode(t.code.code)
      const answer = n % 2 ? await t.a.preview(wrong) : await t.a.request(wrong)
      expect(answer.status).toBe('unknown')
    }
    await asSystem()
    expect(
      await rows(
        `select matched, count(*)::int n from ${priv(s)}.join_code_attempts where user_id = $1 group by 1`,
        [t.outsider],
      ),
    ).toEqual([{ matched: false, n: 10 }])
    await asUser(t.outsider)
    await refused(`select ${s}.preview_campaign_join($1)`, [t.code.code], /Too many attempts/)
    await refused(`select ${s}.request_campaign_join($1)`, [t.code.code], /Too many attempts/)
    // An hour later the hourly limit is lifted; the daily one still counts them.
    await asSystem()
    await db.query(
      `update ${priv(s)}.join_code_attempts set attempted_at = now() - interval '2 hours' where user_id = $1`,
      [t.outsider],
    )
    await asUser(t.outsider)
    expect((await t.a.request(t.code.code)).status).toBe('pending')
    await asSystem()
    await db.query(
      `insert into ${priv(s)}.join_code_attempts(user_id, attempted_at, matched)
        select $1, now() - interval '3 hours', false from generate_series(1, 20)`,
      [t.outsider],
    )
    await asUser(t.outsider)
    await refused(`select ${s}.preview_campaign_join($1)`, [t.code.code], /Too many attempts/)
    // Rows older than a day are pruned on the next attempt.
    await asSystem()
    await db.query(
      `insert into ${priv(s)}.join_code_attempts(user_id, attempted_at, matched)
        values ($1, now() - interval '25 hours', false)`,
      [t.dm],
    )
    await asUser(t.player)
    await t.a.preview(t.code.code)
    await asSystem()
    expect(
      await scalar<number>(
        `select count(*)::int result from ${priv(s)}.join_code_attempts where attempted_at < now() - interval '1 day'`,
      ),
    ).toBe(0)
  })

  it('trips the global breaker only for accounts that failed in the last hour', async () => {
    const t = await table(s)
    const failed = await user('failed')
    const earlier = await user('earlier')
    const clean = await user('clean')
    const guesser = await user('guesser')
    await asUser(failed)
    expect((await t.a.preview(wrongCode(t.code.code))).status).toBe('unknown')
    await asSystem()
    // A failure of two hours ago does not mark an account for the breaker.
    await db.query(
      `insert into ${priv(s)}.join_code_attempts(user_id, attempted_at, matched)
        values ($1, now() - interval '2 hours', false)`,
      [earlier],
    )
    const failures = await scalar<number>(
      `select count(*)::int result from ${priv(s)}.join_code_attempts
        where not matched and attempted_at > now() - interval '1 hour'`,
    )
    const before = await t.a.quota('join_failures_global_per_hour', failures)
    try {
      await asUser(failed)
      await refused(`select ${s}.preview_campaign_join($1)`, [t.code.code], /Too many attempts/)
      await refused(`select ${s}.request_campaign_join($1)`, [t.code.code], /Too many attempts/)
      for (const who of [clean, earlier]) {
        await asUser(who)
        expect((await t.a.preview(t.code.code)).status).toBe('open')
        expect((await t.a.request(t.code.code)).status).toBe('pending')
      }
      // A clean account's wrong guess is answered and counted; its next lookup is refused.
      await asUser(guesser)
      expect((await t.a.preview(wrongCode(t.code.code))).status).toBe('unknown')
      await refused(`select ${s}.preview_campaign_join($1)`, [t.code.code], /Too many attempts/)
    } finally {
      await t.a.quota('join_failures_global_per_hour', before)
    }
  })

  it('answers full for a table at its waiting cap; the account cap refuses any code alike', async () => {
    const t = await table(s)
    const second = await user('second')
    const perCampaign = await t.a.quota('join_requests_pending_per_campaign', 1)
    try {
      await asUser(t.outsider)
      await t.a.request(t.code.code)
      await asUser(second)
      expect((await t.a.preview(t.code.code)).status).toBe('full')
      expect(await t.a.request(t.code.code)).toEqual({
        status: 'full',
        campaign_id: t.c,
        request_id: null,
      })
    } finally {
      await t.a.quota('join_requests_pending_per_campaign', perCampaign)
    }
    await asUser(t.dmB)
    const other = await t.a.ensure(t.b)
    await asSystem()
    const attempts = () =>
      scalar<number>(
        `select count(*)::int result from ${priv(s)}.join_code_attempts where user_id = $1`,
        [t.outsider],
      )
    const counted = await attempts()
    const perUser = await t.a.quota('join_requests_pending_per_user', 1)
    try {
      // Checked before the lookup: a right code, a wrong one and the table already asked get the
      // same error, and none of them is counted.
      await asUser(t.outsider)
      for (const joinCode of [other.code, wrongCode(other.code), t.code.code])
        await refused(`select ${s}.request_campaign_join($1)`, [joinCode], /Too many requests/)
    } finally {
      await t.a.quota('join_requests_pending_per_user', perUser)
    }
    expect(await attempts()).toBe(counted)
    await asUser(t.outsider)
    expect((await t.a.request(other.code)).status).toBe('pending')
  })

  it('commits a batch of lookups in one transaction alike whether a code matched or not', async () => {
    const t = await table(s)
    const batcher = await user('batcher')
    const wrong = wrongCode(t.code.code)
    // The DM and the Player take both seats.
    const before = await t.a.quota('members_per_campaign', 2)
    const answers: string[] = []
    try {
      await asUser(batcher)
      await db.exec('begin')
      try {
        for (const joinCode of [wrong, wrong, t.code.code, wrong])
          answers.push((await t.a.request(joinCode)).status)
        answers.push((await t.a.preview(t.code.code)).status)
        answers.push((await t.a.preview(wrong)).status)
        await db.exec('commit')
      } catch (error) {
        await db.exec('rollback')
        throw error
      }
    } finally {
      await t.a.quota('members_per_campaign', before)
    }
    expect(answers).toEqual(['unknown', 'unknown', 'full', 'unknown', 'full', 'unknown'])
    await asSystem()
    expect(
      await rows(
        `select matched, count(*)::int n from ${priv(s)}.join_code_attempts where user_id = $1
          group by 1 order by 1`,
        [batcher],
      ),
    ).toEqual([
      { matched: false, n: 4 },
      { matched: true, n: 2 },
    ])
  })

  it('prunes old attempts in bounded steps', async () => {
    const t = await table(s)
    await asSystem()
    await db.query(
      `insert into ${priv(s)}.join_code_attempts(user_id, attempted_at, matched)
        select $1, now() - interval '2 days', false from generate_series(1, 150)`,
      [t.dmB],
    )
    const old = () =>
      scalar<number>(
        `select count(*)::int result from ${priv(s)}.join_code_attempts
          where attempted_at < now() - interval '1 day'`,
      )
    const start = await old()
    await asUser(t.outsider)
    await t.a.preview(wrongCode(t.code.code))
    await asSystem()
    expect(await old()).toBe(Math.max(start - 100, 0))
    await asUser(t.outsider)
    await t.a.preview(wrongCode(t.code.code))
    await asSystem()
    expect(await old()).toBe(Math.max(start - 200, 0))
  })

  it('counts seats as email invitations do, at request and again at accept', async () => {
    const t = await table(s)
    await t.a.invite(t.c, t.dm, 'future@example.com')
    await asSystem()
    // DM, Player and one pending invitation of someone not in yet.
    expect(await scalar<number>(`select ${priv(s)}.campaign_seats_taken($1) result`, [t.c])).toBe(3)
    await asUser(t.outsider)
    const asked = await t.a.request(t.code.code)
    const before = await t.a.quota('members_per_campaign', 3)
    try {
      // Waiting requests take no seat, yet the table is full for an invitation and a request.
      await asUser(t.dm)
      await refused(
        `select ${s}.invite_campaign_member($1, 'more@example.com')`,
        [t.c],
        /Member limit/,
      )
      const late = await user('late')
      await asUser(late)
      expect((await t.a.preview(t.code.code)).status).toBe('full')
      expect(await t.a.request(t.code.code)).toEqual({
        status: 'full',
        campaign_id: t.c,
        request_id: null,
      })
      await asUser(t.dm)
      await refused(
        `select ${s}.decide_campaign_join($1, true)`,
        [asked.request_id],
        /Member limit/,
      )
      await t.a.quota('members_per_campaign', 4)
      await asUser(t.dm)
      await t.a.decide(asked.request_id!, true)
      await refused(
        `select ${s}.invite_campaign_member($1, 'more@example.com')`,
        [t.c],
        /Member limit/,
      )
      await asSystem()
      expect(await scalar<number>(`select ${priv(s)}.campaign_seats_taken($1) result`, [t.c])).toBe(
        4,
      )
    } finally {
      await t.a.quota('members_per_campaign', before)
    }
  })

  it('accepts everyone waiting until the table is full', async () => {
    const t = await table(s)
    const ids: string[] = []
    const people: string[] = []
    for (const label of ['one', 'two', 'three']) {
      const who = await user(label)
      people.push(who)
      await asUser(who)
      ids.push((await t.a.request(t.code.code)).request_id!)
    }
    const before = await t.a.quota('members_per_campaign', 4)
    try {
      await asUser(t.player)
      await refused(`select ${s}.decide_all_campaign_joins($1)`, [t.c])
      await asUser(t.dm)
      expect(await t.a.decideAll(t.c)).toEqual({
        status: 'full',
        campaign_id: t.c,
        accepted: people.slice(0, 2),
        remaining: 1,
      })
      await t.a.quota('members_per_campaign', 30)
      await asUser(t.dm)
      expect(await t.a.decideAll(t.c)).toEqual({
        status: 'accepted',
        campaign_id: t.c,
        accepted: [people[2]],
        remaining: 0,
      })
      expect(await t.a.decideAll(t.c)).toMatchObject({ status: 'accepted', accepted: [] })
    } finally {
      await t.a.quota('members_per_campaign', before)
    }
  })
})

describe('PRE mirror', () => {
  it('has the same definer-safe functions, policies and realtime in both environments', async () => {
    await asSystem()
    const fns = await rows<{
      fn: string
      prosecdef: boolean
      proconfig: string[]
      prosrc: string
      anon: boolean
      auth: boolean
    }>(
      `select n.nspname || '.' || p.proname fn, p.prosecdef, p.proconfig, p.prosrc,
         has_function_privilege('anon', p.oid, 'execute') anon,
         has_function_privilege('authenticated', p.oid, 'execute') auth
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private', 'pre', 'pre_private')
         and (p.proname ~ '(^join_|_join$|_joins$|join_code|join_requests)'
           or p.proname in ('is_member_dm', 'campaign_seats_taken'))
         -- RYT-264: the observer of the notices has its own rules in notices.test.ts.
         and p.proname <> 'push_from_join'
       order by 1`,
    )
    const publicFns = [
      'decide_all_campaign_joins',
      'decide_campaign_join',
      'ensure_campaign_join_code',
      'list_campaign_join_requests',
      'my_join_requests',
      'preview_campaign_join',
      'renew_campaign_join_code',
      'request_campaign_join',
      'withdraw_campaign_join',
    ]
    const privateFns = [
      'campaign_seats_taken',
      'is_member_dm',
      'join_admin_holder',
      'join_attempt',
      'join_code_issue',
      'join_code_new',
      'join_code_normalize',
      'join_public_name',
      'join_rate_check',
      'join_require_writable',
      'join_signal',
      'join_state',
    ]
    expect(fns.map((f) => f.fn)).toEqual([
      ...publicFns.map((f) => `pre.${f}`),
      ...privateFns.map((f) => `pre_private.${f}`),
      ...privateFns.map((f) => `private.${f}`),
      ...publicFns.map((f) => `public.${f}`),
    ])
    for (const f of fns) {
      const exposed = f.fn.startsWith('public.') || f.fn.startsWith('pre.')
      expect(f.proconfig, f.fn).toEqual(['search_path=""'])
      expect(f.prosecdef, f.fn).toBe(!/join_code_(new|normalize)|join_require_writable/.test(f.fn))
      expect(f.anon, f.fn).toBe(false)
      expect(f.auth, f.fn).toBe(exposed)
      if (f.fn.startsWith('pre')) expect(f.prosrc, f.fn).not.toMatch(/\bpublic\.|\bprivate\./)
    }
    expect(
      await rows(
        `select schemaname, tablename, policyname, permissive from pg_policies
          where tablename = 'join_request_signals' order by 1, 3`,
      ),
    ).toEqual([
      {
        schemaname: 'pre',
        tablename: 'join_request_signals',
        policyname: 'join_request_signals_read',
        permissive: 'PERMISSIVE',
      },
      {
        schemaname: 'pre',
        tablename: 'join_request_signals',
        policyname: 'mcp_first_party',
        permissive: 'RESTRICTIVE',
      },
      {
        schemaname: 'public',
        tablename: 'join_request_signals',
        policyname: 'join_request_signals_read',
        permissive: 'PERMISSIVE',
      },
      {
        schemaname: 'public',
        tablename: 'join_request_signals',
        policyname: 'mcp_first_party',
        permissive: 'RESTRICTIVE',
      },
    ])
    expect(
      await rows(
        `select schemaname from pg_publication_tables
          where pubname = 'supabase_realtime' and tablename = 'join_request_signals' order by 1`,
      ),
    ).toEqual([{ schemaname: 'pre' }, { schemaname: 'public' }])
    for (const env of ['private', 'pre_private'])
      expect(
        await scalar<number>(
          `select count(*)::int result from ${env}.quota_limits
            where quota like 'join_%' or quota like 'join_requests_%'`,
        ),
      ).toBe(5)
    const constraints = await rows<{ def: string }>(
      `select pg_get_constraintdef(k.oid) def from pg_constraint k
         join pg_class t on t.oid = k.conrelid join pg_namespace n on n.oid = t.relnamespace
        where n.nspname = 'pre' and t.relname = 'join_request_signals' and k.contype = 'f'`,
    )
    expect(constraints.map((k) => k.def)).toEqual([
      'FOREIGN KEY (campaign_id, request_id) REFERENCES pre_private.campaign_join_requests(campaign_id, id) ON DELETE CASCADE',
    ])
  })

  it('keeps PRE writes in PRE and does not use production membership', async () => {
    const pre = await table('pre')
    await asSystem()
    expect(
      await rows('select 1 from private.campaign_join_codes where campaign_id = $1', [pre.c]),
    ).toEqual([])
    await asUser(pre.outsider)
    const asked = await pre.a.request(pre.code.code)
    expect(await api('public').preview(pre.code.code)).toEqual({ status: 'unknown' })
    await asSystem()
    expect(
      await rows('select 1 from private.campaign_join_requests where id = $1', [asked.request_id]),
    ).toEqual([])
    expect(
      await rows('select 1 from public.join_request_signals where request_id = $1', [
        asked.request_id,
      ]),
    ).toEqual([])
    expect(
      await scalar<number>(
        'select count(*)::int result from private.join_code_attempts where user_id = $1',
        [pre.outsider],
      ),
    ).toBe(1)
    const prod = await table('public')
    await asUser(prod.dm)
    await refused('select * from pre.ensure_campaign_join_code($1)', [prod.c])
  })

  it('re-runs cleanly on a database that already has it', async () => {
    await asSystem()
    // 20270224120000 gave this function one more column, which `create or replace` cannot take back.
    for (const s of schemas) await db.exec(`drop function ${s}.my_join_requests()`)
    for (const file of [migration, '20270213120000_table_join_account_data.sql'])
      await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
    const t = await table('pre')
    await asUser(t.outsider)
    expect((await t.a.request(t.code.code)).status).toBe('pending')
  })

  it('keeps both migration files printable ASCII with no escapes', () => {
    // The transport to the hosted database decodes backslash-u escapes, and invisible characters
    // cannot be reviewed.
    const bs = String.fromCharCode(92)
    for (const file of [migration, '20270213120000_table_join_account_data.sql']) {
      const text = readFileSync(`supabase/migrations/${file}`, 'utf8').replaceAll('\r\n', '\n')
      const outside = [...text]
        .map((ch, index) => ({ index, cp: ch.codePointAt(0)! }))
        .filter(({ cp }) => cp !== 0x0a && (cp < 0x20 || cp > 0x7e))
      expect(outside, file).toEqual([])
      expect(text.includes(bs), file).toBe(false)
    }
  })
})
