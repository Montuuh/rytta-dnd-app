import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-263: the next session in account deletion, the account export, retention and the PRE refresh.
const migration = '20270226120000_next_session.sql'
const accountData = '20270226130000_next_session_account_data.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type Next = { id: string; revision: number; day_revision: number; starts_at: string }

const priv = (s: string) => (s === 'public' ? 'private' : 'pre_private')
const sqlOf = (file: string) => readFileSync(`supabase/migrations/${file}`, 'utf8')
const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const scalar = async <T = string>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
const count = async (sql: string, args: unknown[] = []) => {
  await asSystem()
  return scalar<number>(`select count(*)::int result from ${sql}`, args)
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
const day = new Date(Date.now() + 16 * 86_400_000).toISOString().slice(0, 10)
const setDate = async (s: string, c: string, dm: string, place = 'Casa de Koka') => {
  await asUser(dm)
  return (
    await scalar<{ next: Next }>(
      `select ${s}.set_next_session($1,$2,'19:00','Europe/Madrid',$3,'Traed dados',null,null,$4) result`,
      [c, day, place, randomUUID()],
    )
  ).next
}
const answer = async (
  s: string,
  c: string,
  who: string,
  next: Next,
  going: boolean,
  note: string,
) => {
  await asUser(who)
  await db.query(`select ${s}.answer_next_session($1,$2,$3,$4,$5,$6)`, [
    c,
    next.id,
    next.day_revision,
    going,
    note,
    randomUUID(),
  ])
}
/** A campaign with a DM and two Players who have answered. */
async function table(s: string) {
  const dm = await user('koka')
  const bruna = await user('bruna')
  const sael = await user('sael')
  await asUser(dm)
  const c = await scalar(`select ${s}.create_campaign('La Puerta de Sal') result`)
  for (const who of [bruna, sael]) {
    await asUser(dm)
    const invitation = await scalar(`select ${s}.invite_campaign_member($1,$2) result`, [
      c,
      emails.get(who),
    ])
    await asUser(who)
    await db.query(`select ${s}.respond_campaign_invitation($1,true)`, [invitation])
  }
  const next = await setDate(s, c, dm)
  await answer(s, c, bruna, next, true, 'Llego a las 20:00')
  await answer(s, c, sael, next, false, 'Estoy de viaje')
  return { c, dm, bruna, sael, next }
}
const exported = async (s: string, who: string) => {
  await asUser(who)
  return scalar<{ next_session_answers: Json[]; next_sessions: Json[] }>(
    `select ${s}.export_my_data() result`,
  )
}
const patched = async (s: string) => {
  await asSystem()
  const body = (fn: string) => scalar(`select pg_get_functiondef('${fn}'::regprocedure) result`)
  return {
    remove: await body(`${s}.delete_my_account(text,uuid)`),
    export: await body(`${s}.export_my_data()`),
    prune: await body(`${priv(s)}.prune_stale_rows()`),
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
  for (const file of files.filter((f) => f < migration)) await db.exec(sqlOf(file))
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of files.filter((f) => f >= migration)) await db.exec(sqlOf(file))
  await db.exec(relaxQuotasSql)
}, 300_000)
afterAll(() => db.close())

describe('account data of the next session', () => {
  it.each(['pre', 'public'])(
    '%s: exports the own answers, and the dates only of the campaigns one runs',
    async (s) => {
      const t = await table(s)
      const player = await exported(s, t.bruna)
      expect(player.next_session_answers).toEqual([
        {
          campaign_id: t.c,
          starts_at: t.next.starts_at,
          time_zone: 'Europe/Madrid',
          going: true,
          note: 'Llego a las 20:00',
          answered_at: expect.any(String),
          updated_at: expect.any(String),
        },
      ])
      expect(player.next_sessions).toEqual([])
      expect(JSON.stringify(player)).not.toMatch(/Casa de Koka|Estoy de viaje/)

      const dm = await exported(s, t.dm)
      expect(dm.next_session_answers).toEqual([])
      expect(dm.next_sessions).toEqual([
        {
          campaign_id: t.c,
          starts_at: t.next.starts_at,
          time_zone: 'Europe/Madrid',
          place: 'Casa de Koka',
          note: 'Traed dados',
        },
      ])
      expect(JSON.stringify(dm)).not.toMatch(/Llego a las|Estoy de viaje/)
      // Another DM's export has nothing of this campaign, nor has a DM who left it.
      const other = await table(s)
      expect((await exported(s, other.dm)).next_sessions.map((n) => n.campaign_id)).toEqual([
        other.c,
      ])
      await asUser(t.dm)
      await db.query(`select ${s}.change_campaign_member($1,$2,'dm')`, [t.c, t.sael])
      await db.query(`select ${s}.change_campaign_member($1,$2,null)`, [t.c, t.dm])
      expect((await exported(s, t.dm)).next_sessions).toEqual([])
    },
  )

  it.each(['pre', 'public'])('%s: exports a date whose zone the server lost', async (s) => {
    const t = await table(s)
    await asSystem()
    await db.query(
      `update ${priv(s)}.next_sessions set time_zone = 'Atlantis/Gone' where campaign_id = $1`,
      [t.c],
    )
    const stored = { starts_at: t.next.starts_at, time_zone: 'Atlantis/Gone' }
    expect((await exported(s, t.dm)).next_sessions).toEqual([expect.objectContaining(stored)])
    expect((await exported(s, t.bruna)).next_session_answers).toEqual([
      expect.objectContaining(stored),
    ])
  })

  // PRE first: deleting the account in production removes the shared Auth user.
  it.each(['pre', 'public'])('%s: deleting an account deletes its answer alone', async (s) => {
    const t = await table(s)
    const requests = (who: string) =>
      count(`${priv(s)}.campaign_requests where actor_id = $1`, [who])
    expect([await requests(t.bruna), await requests(t.sael), await requests(t.dm)]).toEqual([
      1, 1, 1,
    ])
    await asUser(t.bruna)
    const key = randomUUID()
    await db.query(`select ${s}.prepare_account_deletion($1)`, [key])
    const deleted = await scalar<Json>(`select ${s}.delete_my_account('DELETE', $1) result`, [key])
    expect(deleted.auth_user).toBe(s === 'pre' ? 'shared' : 'deleted')
    expect(await count(`${priv(s)}.next_session_answers where user_id = $1`, [t.bruna])).toBe(0)
    expect(await count(`${priv(s)}.next_session_answers where user_id = $1`, [t.sael])).toBe(1)
    expect(await count(`${priv(s)}.next_sessions where campaign_id = $1`, [t.c])).toBe(1)
    // In PRE nothing else removes the requests: the Auth user stays.
    expect([await requests(t.bruna), await requests(t.sael), await requests(t.dm)]).toEqual([
      0, 1, 1,
    ])
  })

  it.each(['public', 'pre'])('%s: retention keeps 90 days', async (s) => {
    const kept = [await table(s), await table(s), await table(s)]
    const gone = [await table(s), await table(s)]
    const store = async (c: string, assignment: string) => {
      await asSystem()
      await db.query(`update ${priv(s)}.next_sessions set ${assignment} where campaign_id = $1`, [
        c,
      ])
    }
    const ago = (days: number) => `now() - interval '${days} days'`
    await store(kept[0]!.c, `starts_at = ${ago(89)}`)
    // What counts is when it ended, if it did.
    await store(kept[1]!.c, `starts_at = ${ago(91)}, ended_at = ${ago(89)}`)
    await store(gone[0]!.c, `starts_at = ${ago(91)}`)
    await store(gone[1]!.c, `starts_at = ${ago(92)}, ended_at = ${ago(91)}`)
    await asSystem()
    const result = await scalar<Json>(`select ${priv(s)}.prune_stale_rows() result`)
    expect(result).toMatchObject({ next_sessions: 2, player_news_expired: 0 })
    const left = async (tables: { c: string }[], name: string) =>
      count(`${priv(s)}.${name} where campaign_id = any($1)`, [tables.map((t) => t.c)])
    expect(await left(kept, 'next_sessions')).toBe(3)
    expect(await left(kept, 'next_session_answers')).toBe(6)
    expect(await left(gone, 'next_sessions')).toBe(0)
    expect(await left(gone, 'next_session_answers')).toBe(0)
  })

  it('patches each function once when the file runs again, and keeps what was there', async () => {
    await asSystem()
    await db.exec(sqlOf(accountData))
    for (const s of ['public', 'pre']) {
      const now = await patched(s)
      expect(now.remove.split('.next_session_answers where user_id = viewer')).toHaveLength(2)
      expect(now.export.split("'next_session_answers', coalesce(")).toHaveLength(2)
      expect(now.export.split("'next_sessions', coalesce(")).toHaveLength(2)
      expect(now.prune.split("'next_sessions', n)")).toHaveLength(2)
      expect(now.remove).toContain(`delete from ${priv(s)}.player_news where user_id = viewer;`)
      expect(now.remove).toContain(`delete from ${s}.profiles where user_id = viewer;`)
      for (const section of ["'news'", "'join_requests'", "'memberships'"])
        expect(now.export).toContain(section)
      for (const key of ['player_news_expired', 'account_deletion_requests', 'campaign_requests'])
        expect(now.prune).toContain(key)
      if (s === 'pre')
        for (const body of Object.values(now)) expect(body).not.toMatch(/\bpublic\.|\bprivate\./)
    }
  })

  it.each([
    ['delete_my_account', 'public.delete_my_account(text,uuid)', 'profiles where user_id'],
    ['export_my_data', 'pre.export_my_data()', 'sections := jsonb_build_object('],
    ['prune_stale_rows', 'private.prune_stale_rows()', 'account_deletion_requests r'],
  ])('stops when the place to patch in %s is gone', async (name, fn, anchor) => {
    await asSystem()
    await db.exec('begin')
    try {
      const body = await scalar(`select pg_get_functiondef('${fn}'::regprocedure) result`)
      // The function as it was before the patch, and with its anchor written another way.
      const before = body
        .replaceAll('next_session', 'nxt_session')
        .replaceAll(anchor, anchor.replace(/ (?=\S+$)/, '  '))
      expect(before).not.toBe(body)
      await db.exec(before)
      await expect(db.exec(sqlOf(accountData))).rejects.toThrow(
        new RegExp(`${name} changed: .* not found`),
      )
    } finally {
      await db.exec('rollback')
    }
  })

  it('a PRE refresh brings the tables without their rows, and they work', async () => {
    const t = await table('public')
    expect(await count('private.next_sessions')).toBeGreaterThan(0)
    await asSystem()
    await db.exec('begin isolation level repeatable read')
    const report = (
      await scalar<{ tables: { source: string; schemaOnly: boolean }[] }>(
        'select pre_admin.refresh(true,false) result',
      )
    ).tables
    await db.exec('commit')
    expect(await count('private.campaign_requests')).toBeGreaterThan(0)
    for (const name of ['next_sessions', 'next_session_answers', 'campaign_requests']) {
      expect(report.find((r) => r.source === `private.${name}`)).toMatchObject({ schemaOnly: true })
      expect(await count(`pre_private.${name}`)).toBe(0)
    }
    expect(await count('private.next_sessions where campaign_id = $1', [t.c])).toBe(1)
    expect(
      await count(
        `unnest(array['anon','authenticated','service_role']) r(name),
           unnest(array['pre_private.next_sessions','pre_private.next_session_answers']) x(tbl)
          where has_table_privilege(r.name, x.tbl, 'select')`,
      ),
    ).toBe(0)

    // The copied campaign can have its own date: keys, functions and triggers point at PRE.
    const next = await setDate('pre', t.c, t.dm, 'Sala de pruebas')
    await answer('pre', t.c, t.bruna, next, true, '')
    await asSystem()
    await expect(
      db.query('update pre_private.next_sessions set day_revision = 2 where campaign_id = $1', [
        t.c,
      ]),
    ).rejects.toThrow(/foreign key/)
    await db.query(
      'update pre_private.next_sessions set starts_at = now() where campaign_id = $1',
      [t.c],
    )
    await asUser(t.dm)
    await db.query('select pre.open_chronicle_session($1,$2)', [t.c, randomUUID()])
    expect(await count('pre_private.next_sessions where started_at is not null')).toBe(1)
    expect(await count('private.next_sessions where started_at is not null')).toBe(0)
    await asUser(t.dm)
    await db.query('select pre.change_campaign_member($1,$2,null)', [t.c, t.bruna])
    expect(await count('pre_private.next_session_answers')).toBe(0)
    expect(await count('private.next_session_answers where campaign_id = $1', [t.c])).toBe(2)
  })
})
