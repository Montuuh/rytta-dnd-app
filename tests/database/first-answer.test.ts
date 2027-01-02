import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { migrated, standIns } from './migrated.ts'

// RYT-301: who may open a connection, and when the server is kept awake. net.http_get and realtime.subscription are
// stand-ins: the first writes down each call.
let db: PGlite
const key = 'sb_publishable_browser_test_fixture'
beforeAll(async () => {
  db = await migrated({
    on: standIns({
      more: `create schema net;
      create table net.calls(url text, headers jsonb, wait integer);
      create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}',
        timeout_milliseconds integer default 5000) returns bigint language sql as
        $$ insert into net.calls values ($1, $3, $4); select 1::bigint $$;
      create schema realtime;
      create table realtime.subscription(id bigint generated always as identity, entity text);`,
    }),
  })
}, 240_000)
afterAll(() => db.close())

const rows = async <T>(sql: string) => (await db.query<T>(sql)).rows
const keepAwake = async () => (await rows<{ n: number }>('select private.keep_awake() n'))[0]!.n
const calls = () => rows<{ url: string; headers: unknown; wait: number }>('select * from net.calls')
beforeEach(() =>
  db.exec(`reset role; delete from net.calls; delete from realtime.subscription;
    delete from public.campaign_changes; update private.awake_settings set api_key = '${key}', connections = 6`),
)

describe('keeping the server awake', () => {
  it('does nothing while nobody is in', async () => {
    expect(await keepAwake()).toBe(0)
    expect(await calls()).toEqual([])
  })
  it('calls as many times as connections while somebody has Rytta open', async () => {
    await db.exec(`insert into realtime.subscription(entity) values ('trades')`)
    expect(await keepAwake()).toBe(6)
    expect(await calls()).toEqual(
      Array.from({ length: 6 }, () => ({
        url: 'https://ekscdsmniukuxqjixapu.supabase.co/rest/v1/rpc/awake',
        headers: { apikey: key },
        wait: 5000,
      })),
    )
  })
  it('goes on for a quarter of an hour after the last change, with every phone asleep', async () => {
    await db.exec(`insert into public.campaign_changes(campaign_id, part, created_at)
      values (gen_random_uuid(), 'vitals', now() - interval '14 minutes')`)
    expect(await keepAwake()).toBe(6)
    await db.exec(`update public.campaign_changes set created_at = now() - interval '16 minutes'`)
    expect(await keepAwake()).toBe(0)
  })
  it('is off without a key, as in a new project', async () => {
    await db.exec(`insert into realtime.subscription(entity) values ('trades');
      update private.awake_settings set api_key = null`)
    expect(await keepAwake()).toBe(0)
    expect(await calls()).toEqual([])
  })
  it('takes only a publishable key and this kind of address', async () => {
    for (const bad of [
      `api_key = 'sb_secret_something'`,
      `api_key = 'eyJhbGciOiJIUzI1NiJ9.x.y'`,
      `api_url = 'http://example.com'`,
      `api_url = 'https://example.com/path'`,
      `connections = 50`,
    ])
      await expect(db.exec(`update private.awake_settings set ${bad}`), bad).rejects.toThrow(
        /check constraint/,
      )
  })
})

it('the nightly run deletes what its job and the others of Rytta wrote, and nothing else', async () => {
  await db.exec(`create schema cron;
    create table cron.job(jobid bigint, jobname text);
    create table cron.job_run_details(jobid bigint, end_time timestamptz);
    insert into cron.job values (1, 'rytta-keep-awake'), (2, 'rytta-push-tick'), (3, 'rytta-failure-mail'), (4, 'other');
    insert into cron.job_run_details select n, now() - age from generate_series(1, 4) n,
      unnest(array[interval '3 days', interval '1 hour']) age;`)
  await db.query('select private.prune_stale_rows()')
  expect(
    await rows(
      'select jobid::int id, count(*)::int kept from cron.job_run_details group by 1 order by 1',
    ),
  ).toEqual([
    { id: 1, kept: 1 },
    { id: 2, kept: 1 },
    { id: 3, kept: 1 },
    { id: 4, kept: 2 },
  ])
  await db.exec('drop schema cron cascade')
})

describe('who may', () => {
  it.each(['anon', 'authenticated'])(
    '%s opens a connection and sees nothing else',
    async (role) => {
      await db.exec(`set role ${role}`)
      expect(await rows('select public.awake() answer')).toEqual([{ answer: true }])
      for (const sql of [
        'select * from private.awake_settings',
        `update private.awake_settings set connections = 1`,
        'select private.keep_awake()',
      ])
        await expect(db.query(sql), sql).rejects.toThrow('permission denied')
      await db.exec('reset role')
    },
  )
  it('the service role does not either', async () => {
    await db.exec('set role service_role')
    await expect(db.query('select private.keep_awake()')).rejects.toThrow('permission denied')
    await expect(db.query('select * from private.awake_settings')).rejects.toThrow(
      'permission denied',
    )
    await db.exec('reset role')
  })
})
