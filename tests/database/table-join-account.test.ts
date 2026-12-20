import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-245: join requests, code attempts and table codes in account deletion and the export.
const migration = '20270212120000_table_join.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type JoinExport = {
  id: string
  campaign_id: string
  campaign_name: string | null
  status: string
  created_at: string
  expires_at: string
  decided_at: string | null
}

const priv = (s: string) => (s === 'public' ? 'private' : 'pre_private')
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
const rows = async (sql: string, args: unknown[] = []) => (await db.query<Json>(sql, args)).rows

const emails = new Map<string, string>()
async function user(label: string) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await asSystem()
  await db.query(
    'insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data, created_at) values ($1, $2, now(), $3, now())',
    [id, emails.get(id), JSON.stringify({ full_name: label })],
  )
  return id
}
async function join(s: string, c: string, dm: string, who: string) {
  await asUser(dm)
  const invitation = await scalar<string>(`select ${s}.invite_campaign_member($1, $2) result`, [
    c,
    emails.get(who),
  ])
  await asUser(who)
  await db.query(`select ${s}.respond_campaign_invitation($1, true)`, [invitation])
}
const code = async (s: string, c: string) =>
  scalar<string>(`select x.code result from ${s}.ensure_campaign_join_code($1) x`, [c])
const request = async (s: string, joinCode: string) =>
  scalar<{ status: string; request_id: string }>(`select ${s}.request_campaign_join($1) result`, [
    joinCode,
  ])
const exportOf = async (s: string) =>
  (await scalar<{ join_requests: JoinExport[] }>(`select ${s}.export_my_data() result`))
    .join_requests
async function deleteAccount(s: string, who: string) {
  await asUser(who)
  const key = randomUUID()
  await db.query(`select ${s}.prepare_account_deletion($1)`, [key])
  return scalar<Json>(`select ${s}.delete_my_account('DELETE', $1) result`, [key])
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

describe('account data of joining a table', () => {
  // PRE first: deleting the account in production removes the shared Auth user.
  it.each(['pre', 'public'])(
    '%s: exports the own requests and deletes them, keeping earlier deletion steps',
    async (s) => {
      const dm = await user('dm')
      const coDm = await user('codm')
      const asker = await user('asker')
      await asUser(dm)
      const keep = await scalar<string>(`select ${s}.create_campaign('Keep') result`)
      const other = await scalar<string>(`select ${s}.create_campaign('Other') result`)
      await join(s, keep, dm, coDm)
      await asUser(dm)
      await db.query(`select ${s}.change_campaign_member($1, $2, 'dm')`, [keep, coDm])
      // The co-DM renews the code, so a code row names them as its creator.
      await asUser(coDm)
      const keepCode = (
        await scalar<{ code: string }>(
          `select to_jsonb(x) result from ${s}.renew_campaign_join_code($1, 0) x`,
          [keep],
        )
      ).code
      await asUser(dm)
      const otherCode = await code(s, other)

      await asUser(asker)
      expect((await request(s, 'ZZZZZZ')).status).toBe('unknown')
      const refusedReq = await request(s, otherCode)
      const waiting = await request(s, keepCode)
      await asUser(dm)
      await db.query(`select ${s}.decide_campaign_join($1, false)`, [refusedReq.request_id])

      await asUser(asker)
      const exported = await exportOf(s)
      expect(exported).toEqual([
        {
          id: refusedReq.request_id,
          campaign_id: other,
          campaign_name: null,
          status: 'refused',
          created_at: expect.any(String),
          expires_at: expect.any(String),
          decided_at: expect.any(String),
        },
        {
          id: waiting.request_id,
          campaign_id: keep,
          campaign_name: 'Keep',
          status: 'pending',
          created_at: expect.any(String),
          expires_at: expect.any(String),
          decided_at: null,
        },
      ])
      await asUser(dm)
      expect(await exportOf(s)).toEqual([])

      // The co-DM accepts; the accepted request keeps the name, the member is in.
      await asUser(coDm)
      await db.query(`select ${s}.decide_campaign_join($1, true)`, [waiting.request_id])
      await asUser(asker)
      expect((await exportOf(s)).map((r) => [r.status, r.campaign_name])).toEqual([
        ['refused', null],
        ['accepted', 'Keep'],
      ])

      await asSystem()
      const body = await scalar<string>(
        `select pg_get_functiondef('${s}.delete_my_account(text,uuid)'::regprocedure) result`,
      )
      for (const kept of [
        `update ${s}.market_events set created_by = null where created_by = viewer;`,
        `update ${s}.gold_movements set actor_id = null where actor_id = viewer;`,
        `delete from ${priv(s)}.campaign_join_requests where user_id = viewer;`,
        `delete from ${s}.profiles where user_id = viewer;`,
      ])
        expect(body).toContain(kept)
      // Code attempts are left to the daily pruning and the Auth user's own deletion.
      expect(body).not.toContain('join_code_attempts')
      const exportBody = await scalar<string>(
        `select pg_get_functiondef('${s}.export_my_data()'::regprocedure) result`,
      )
      for (const section of ["'market_events'", "'gold_movements'", "'join_requests'"])
        expect(exportBody).toContain(section)

      // Leave the table and ask again, so a waiting request exists when the account goes.
      await asUser(asker)
      await db.query(`select ${s}.change_campaign_member($1, $2, null)`, [keep, asker])
      await asUser(asker)
      const again = await request(s, keepCode)
      expect(again.status).toBe('pending')
      const deleted = await deleteAccount(s, asker)
      await asSystem()
      expect(
        await rows(`select id from ${priv(s)}.campaign_join_requests where user_id = $1`, [asker]),
      ).toEqual([])
      expect(
        await rows(`select request_id from ${s}.join_request_signals where user_id = $1`, [asker]),
      ).toEqual([])
      // In production the Auth user goes and its attempts with it (foreign key cascade, in both
      // environments); in PRE the shared Auth user stays and so do its attempts.
      expect(deleted.auth_user).toBe(s === 'pre' ? 'shared' : 'deleted')
      expect(
        await rows(`select matched from ${priv(s)}.join_code_attempts where user_id = $1`, [asker]),
      ).toHaveLength(s === 'pre' ? 4 : 0)

      // The co-DM decided a request and created a code: both stay, without them.
      const helper = await user('helper')
      await asUser(helper)
      const helped = await request(s, keepCode)
      await asUser(coDm)
      await db.query(`select ${s}.decide_campaign_join($1, true)`, [helped.request_id])
      await deleteAccount(s, coDm)
      await asSystem()
      expect(
        await rows(
          `select status, decided_by from ${priv(s)}.campaign_join_requests where id = $1`,
          [helped.request_id],
        ),
      ).toEqual([{ status: 'accepted', decided_by: null }])
      expect(
        await rows(`select created_by from ${priv(s)}.campaign_join_codes where campaign_id = $1`, [
          keep,
        ]),
      ).toEqual([{ created_by: null }])
    },
  )

  it('pre: deleting the account does not reset the code attempt limits', async () => {
    const dm = await user('limitdm')
    const asker = await user('limitasker')
    await asUser(dm)
    const c = await scalar<string>(`select pre.create_campaign('Limits') result`)
    const right = await code('pre', c)
    const wrong = right.startsWith('2') ? '333333' : '222222'
    await asUser(asker)
    for (let n = 0; n < 10; n++) expect((await request('pre', wrong)).status).toBe('unknown')
    await expect(db.query('select pre.preview_campaign_join($1)', [right])).rejects.toThrow(
      /Too many attempts/,
    )
    expect(await deleteAccount('pre', asker)).toMatchObject({ auth_user: 'shared' })
    await asSystem()
    expect(
      await scalar<number>(
        'select count(*)::int result from pre_private.join_code_attempts where user_id = $1 and not matched',
        [asker],
      ),
    ).toBe(10)
    await asUser(asker)
    await expect(db.query('select pre.preview_campaign_join($1)', [right])).rejects.toThrow(
      /Too many attempts/,
    )
    await expect(db.query('select pre.request_campaign_join($1)', [right])).rejects.toThrow(
      /Too many attempts/,
    )
  })

  it('patches each function once when the file runs again', async () => {
    await asSystem()
    await db.exec(
      readFileSync('supabase/migrations/20270213120000_table_join_account_data.sql', 'utf8'),
    )
    for (const s of ['public', 'pre']) {
      const body = await scalar<string>(
        `select pg_get_functiondef('${s}.delete_my_account(text,uuid)'::regprocedure) result`,
      )
      expect(body.split('.campaign_join_requests where user_id = viewer').length).toBe(2)
      const exportBody = await scalar<string>(
        `select pg_get_functiondef('${s}.export_my_data()'::regprocedure) result`,
      )
      expect(exportBody.split("'join_requests', coalesce(").length).toBe(2)
      if (s === 'pre') expect(exportBody).not.toMatch(/\bpublic\.|\bprivate\./)
    }
  })
})
