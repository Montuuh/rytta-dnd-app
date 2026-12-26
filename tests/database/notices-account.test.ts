import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  all,
  files,
  openNotices,
  priv,
  schemas,
  sqlOf,
  type Notices,
  type Schema,
} from './notices-fixture.ts'

// RYT-264: the notices in account deletion, the account export and retention.
let n: Notices
beforeAll(async () => {
  n = await openNotices()
  await n.open()
}, 300_000)
afterAll(() => n.db.close())

const count = (sql: string, args: unknown[] = []) =>
  n.value<number>(`select count(*)::int result from ${sql}`, args)
const prune = (s: Schema) =>
  n.value<Record<string, number>>(`select ${priv(s)}.prune_stale_rows() result`)
const patched = async (s: Schema) => ({
  remove: await n.value(
    `select pg_get_functiondef('${s}.delete_my_account(text,uuid)'::regprocedure) result`,
  ),
  export: await n.value(`select pg_get_functiondef('${s}.export_my_data()'::regprocedure) result`),
  prune: await n.value(
    `select pg_get_functiondef('${priv(s)}.prune_stale_rows()'::regprocedure) result`,
  ),
})

describe.each(schemas)('account data of the notices in %s', (s) => {
  it('exports the own devices with the host of the service, never the address or its keys', async () => {
    const t = await n.table(s)
    const sub = n.subscription(s)
    await n.asUser(t.bruna)
    await n.register(s, sub, { turn: true }, 'America/Bogota', 'en')
    await n.phone(s, t.sael)
    await n.asUser(t.bruna)
    const data = await n.scalar<{ notice_devices: unknown[] }>(
      `select ${s}.export_my_data() result`,
    )
    expect(data.notice_devices).toEqual([
      {
        created_at: expect.any(String),
        seen_at: expect.any(String),
        language: 'en',
        time_zone: 'America/Bogota',
        turn: true,
        gift: false,
        next: false,
        join: false,
        show: false,
        muted_until: null,
        service: 'fcm.googleapis.com',
      },
    ])
    const raw = JSON.stringify(data)
    for (const secret of [sub.endpoint, sub.endpoint.slice(-20), sub.p256dh, sub.auth])
      expect(raw).not.toContain(secret)
    expect(raw).not.toContain(n.sessions.get(t.bruna))
    await n.asUser(t.outsider)
    expect(
      (await n.scalar<{ notice_devices: unknown[] }>(`select ${s}.export_my_data() result`))
        .notice_devices,
    ).toEqual([])
  })

  it('keeps 2 days of turns and gifts, 45 of the dates, and the devices in use', async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna)
    const add = (key: string, kind: string, state: string, days: number) =>
      n.system(
        `insert into ${priv(s)}.push_outbox(device_id, campaign_id, kind, event_key, state, expires_at, created_at, settled_at)
           values ($1,$2,$3,$4,$5, now() + interval '1 day', now() - make_interval(days => $6),
             case when $5 <> 'pending' then now() - make_interval(days => $6) end)`,
        [device, t.c, kind, key, state, days],
      )
    await add('turn-1', 'turn', 'sent', 1)
    await add('turn-3', 'turn', 'sent', 3)
    await add('gift-3', 'gift', 'dropped', 3)
    await add('join-3', 'join', 'sent', 3)
    await add('join-waits', 'join', 'pending', 3)
    await add('next-44', 'next', 'sent', 44)
    await add('all-46', 'all_answered', 'sent', 46)
    await n.phone(s, t.sael)
    await n.system(
      `update ${priv(s)}.push_devices set seen_at = now() - interval '181 days' where user_id = $1`,
      [t.sael],
    )
    await n.phone(s, t.ilse)
    await n.system('delete from auth.sessions where user_id = $1', [t.ilse])
    expect(await prune(s)).toMatchObject({ push_outbox: 4, push_devices: 2 })
    expect((await n.notices(s, t.c)).map((x) => x.event_key).sort()).toEqual([
      'join-waits',
      'next-44',
      'turn-1',
    ])
    expect(await count(`${priv(s)}.push_devices where user_id = $1`, [t.bruna])).toBe(1)
    expect(await count(`${priv(s)}.push_devices where user_id = any($1)`, [[t.sael, t.ilse]])).toBe(
      0,
    )
  })

  it('needs no table of sign-ins while nobody has a device', async () => {
    await n.system(`delete from ${priv(s)}.push_devices`)
    await n.system('alter table auth.sessions rename to sessions_gone')
    try {
      expect(await prune(s)).toMatchObject({ push_devices: 0 })
      await n.system(`select ${priv(s)}.push_tick()`)
    } finally {
      await n.system('alter table auth.sessions_gone rename to sessions')
    }
  })

  it('cuts the log of the minute to 2 days, and lets the rest run if it cannot', async () => {
    await n.system('create schema cron')
    await n.system('create table cron.job(jobid bigint, jobname text)')
    try {
      // A log it cannot read, first.
      await n.system('create table cron.job_run_details(jobid bigint)')
      expect(await prune(s)).toHaveProperty('account_deletion_requests')
      await n.system('drop table cron.job_run_details')
      await n.system('create table cron.job_run_details(jobid bigint, end_time timestamptz)')
      await n.system(`insert into cron.job values (1, 'rytta-push-tick'), (2, 'other')`)
      await n.system(`insert into cron.job_run_details values (1, now() - interval '3 days'),
        (1, now() - interval '1 day'), (2, now() - interval '3 days')`)
      await prune(s)
      expect(await n.system('select jobid::int from cron.job_run_details order by 1')).toEqual([
        { jobid: 1 },
        { jobid: 2 },
      ])
    } finally {
      await n.system('drop schema cron cascade')
    }
  })
})

describe('deleting an account', () => {
  // PRE first: deleting the account in production removes the shared Auth user.
  it.each(['pre', 'public'] as const)('%s: takes the devices of that account alone', async (s) => {
    const t = await n.table(s)
    for (const who of [t.bruna, t.sael]) await n.phone(s, who, all)
    await n.gold(s, t.c, t.dm, [
      [t.characters.Bruna!, 5],
      [t.characters.Sael!, 5],
    ])
    await n.asUser(t.bruna)
    const key = randomUUID()
    await n.db.query(`select ${s}.prepare_account_deletion($1)`, [key])
    await n.scalar(`select ${s}.delete_my_account('DELETE', $1) result`, [key])
    expect(await count(`${priv(s)}.push_devices where user_id = $1`, [t.bruna])).toBe(0)
    expect(await count(`${priv(s)}.push_devices where user_id = $1`, [t.sael])).toBe(1)
    expect((await n.notices(s, t.c)).map((x) => x.user_id)).toEqual([t.sael])
  })
})

describe('the patches', () => {
  it('are there once after running the file again, and keep what was there', async () => {
    await n.asSystem()
    await n.db.exec(sqlOf(files.account))
    for (const s of schemas) {
      const now = await patched(s)
      expect(now.remove.split('.push_devices where user_id = viewer')).toHaveLength(2)
      expect(now.export.split("'notice_devices', coalesce(")).toHaveLength(2)
      expect(now.prune.split("'push_outbox', n)")).toHaveLength(2)
      for (const kept of ['next_session_answers', 'campaign_requests', 'player_news', 'profiles'])
        expect(now.remove).toContain(`${kept} where`)
      for (const kept of ["'next_sessions'", "'next_session_answers'", "'news'", "'memberships'"])
        expect(now.export).toContain(kept)
      for (const kept of ['next_sessions', 'player_news_expired', 'account_deletion_requests'])
        expect(now.prune).toContain(kept)
      if (s === 'pre')
        for (const body of Object.values(now)) expect(body).not.toMatch(/\bpublic\.|\bprivate\./)
    }
  })

  it.each([
    ['delete_my_account', 'public.delete_my_account(text,uuid)', 'profiles where user_id'],
    ['export_my_data', 'pre.export_my_data()', 'sections := jsonb_build_object('],
    ['prune_stale_rows', 'private.prune_stale_rows()', 'account_deletion_requests r'],
  ])('stop when the place to patch in %s is gone', async (name, fn, anchor) => {
    await n.asSystem()
    await n.db.exec('begin')
    try {
      const body = await n.scalar(`select pg_get_functiondef('${fn}'::regprocedure) result`)
      // The function as it was before the patch, and with its anchor written another way.
      const before = body
        .replaceAll('push_devices', 'psh_devices')
        .replaceAll('notice_devices', 'ntc_devices')
        .replaceAll(anchor, anchor.replace(/ (?=\S+$)/, '  '))
      expect(before).not.toBe(body)
      await n.db.exec(before)
      await expect(n.db.exec(sqlOf(files.account))).rejects.toThrow(
        new RegExp(`${name} changed: .* not found`),
      )
    } finally {
      await n.db.exec('rollback')
    }
  })
})
