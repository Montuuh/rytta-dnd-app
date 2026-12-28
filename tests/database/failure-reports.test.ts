import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  openNotices,
  priv,
  schemas,
  sqlOf,
  type Notices,
  type Row,
  type Schema,
} from './notices-fixture.ts'

// RYT-276: the failures of a person's phone. What the device cleans is in src/shared/lib/failures; here, who may
// write and read, what the server keeps, how one opens again, the mail, and account deletion, export and retention.
const files = [
  '20270308120000_failure_reports.sql',
  '20270308130000_failure_reports_account_data.sql',
]
const tables = ['failure_settings', 'failures', 'failure_reports']
const adminCalls = [
  'admin_list_failures()',
  'admin_count_failures()',
  `admin_get_failure('${randomUUID()}')`,
  `admin_resolve_failure('${randomUUID()}', true)`,
]
/** A build made at that moment, as vite.config.ts names it. */
const build = (at: number, sha = 'cf9ed399e324') => `${sha}-${at.toString(36)}`
const old = Date.UTC(2026, 11, 26)

type Report = Record<string, unknown> & { id: string }
type Item = {
  id: string
  kind: string
  times: number
  people: number
  names: string[]
  note: string | null
  resolved_at: string | null
}
type Mail = { to: string[]; items: (Row & { id: string; kind: string; place: string })[] }

let n: Notices
let boss: string
beforeAll(async () => {
  n = await openNotices()
  boss = await n.user('boss')
  for (const s of schemas)
    await n.system(`insert into ${priv(s)}.super_admins(user_id) values ($1)`, [boss])
}, 300_000)
afterAll(() => n.db.close())

const report = (over: Row = {}): Report => ({
  id: randomUUID(),
  kind: 'crash',
  place: '/campaign/:id/inventory',
  cause: 'TypeError:slot',
  error: "TypeError: undefined is not an object (evaluating 'e.slot')",
  trace: 'at Xe (inventory-a1b2.js:12:3456)',
  build: build(old),
  device: 'iPhone',
  browser: 'Safari',
  installed: true,
  at: Date.now(),
  ...over,
})
/** As the application sends it: of whoever is signed in, unless it says of whom. */
const send = (s: Schema, body: unknown) =>
  n.scalar<{ accepted: boolean }>(
    `select ${s}.report_failure(case when jsonb_typeof($1::jsonb) = 'object'
        then jsonb_build_object('by', auth.uid()) else '{}'::jsonb end || $1::jsonb) result`,
    [JSON.stringify(body)],
  )
const list = async (s: Schema) => {
  await n.asUser(boss)
  return n.scalar<Item[]>(`select ${s}.admin_list_failures() result`)
}
const detail = async (s: Schema, id: string) => {
  await n.asUser(boss)
  return n.scalar<Row>(`select ${s}.admin_get_failure($1) result`, [id])
}
const resolve = async (s: Schema, id: string, resolved = true) => {
  await n.asUser(boss)
  await n.db.query(`select ${s}.admin_resolve_failure($1,$2)`, [id, resolved])
}
const claim = async (s: Schema) => {
  const wake = await n.token(s)
  return n.service<Mail | null>(s, 'failure_mail_claim($1)', [wake])
}
const settle = async (s: Schema, results: unknown) => {
  const wake = await n.token(s)
  await n.service(s, 'failure_mail_settle($1,$2)', [wake, JSON.stringify(results)])
}
const wakes = async () =>
  (
    await n.system<{ url: string }>(
      `select url from net.calls where url like '%failure-mail%' order by id`,
    )
  ).map(({ url }) => url.split('/').at(-1))
/** Every row of an environment, and nothing written by mail yet. */
const clear = async () => {
  for (const s of schemas) await n.system(`delete from ${priv(s)}.failures`)
  await n.system('delete from net.calls')
}

describe.each(schemas)('%s: who reads and writes', (s) => {
  beforeEach(clear)

  it('keeps the tables and the helpers from every role', async () => {
    expect(
      await n.system(
        `select r.rolname, t.name from pg_roles r, unnest($1::text[]) t(name)
          where r.rolname in ('anon', 'authenticated', 'service_role') and has_table_privilege(r.rolname, t.name,
            'select, insert, update, delete, truncate, references, trigger')`,
        [tables.map((name) => `${priv(s)}.${name}`)],
      ),
    ).toEqual([])
    const functions = await n.system<{ fn: string; who: string[]; config: string[]; def: string }>(
      `select p.proname fn, p.proconfig config, pg_get_functiondef(p.oid) def,
          array(select r.rolname::text from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role')
            and has_function_privilege(r.rolname, p.oid, 'execute') order by 1) who
         from pg_proc p where p.pronamespace in ($1::regnamespace, $2::regnamespace)
          and (p.proname like '%failure%') order by 1`,
      [s, priv(s)],
    )
    expect(Object.fromEntries(functions.map(({ fn, who }) => [fn, who]))).toEqual({
      admin_count_failures: ['authenticated'],
      admin_get_failure: ['authenticated'],
      admin_list_failures: ['authenticated'],
      admin_resolve_failure: ['authenticated'],
      failure_admin: [],
      failure_build_time: [],
      failure_clean: [],
      failure_count: [],
      failure_mail_claim: ['service_role'],
      failure_mail_settle: ['service_role'],
      failure_mail_share: [],
      failure_mail_tick: [],
      failure_mail_wake: [],
      report_failure: ['anon', 'authenticated'],
    })
    for (const { fn, config, def } of functions) {
      expect(config, fn).toContain('search_path=""')
      if (s === 'pre') expect(def, fn).not.toMatch(/\bpublic\.|\bprivate\./)
      else expect(def, fn).not.toMatch(/\bpre(_private)?\./)
    }
  })

  it('refuses what only a super admin reads to anon, an outsider, a Player, a DM and an OAuth token', async () => {
    const t = await n.table(s)
    const other = await n.table(s)
    await n.asUser(t.bruna)
    await send(s, report({ campaign: t.c }))
    await n.asRole('anon')
    for (const call of adminCalls)
      await expect(n.db.query(`select ${s}.${call}`)).rejects.toThrow(/permission denied/)
    for (const who of [t.outsider, t.bruna, t.dm, other.dm]) {
      await n.asUser(who)
      for (const call of adminCalls)
        await expect(n.db.query(`select ${s}.${call}`), call).rejects.toThrow(/^Forbidden$/)
    }
    await n.asUser(boss, { client_id: 'some-ai' })
    for (const call of adminCalls)
      await expect(n.db.query(`select ${s}.${call}`), call).rejects.toThrow(/^Forbidden$/)
    await expect(send(s, report())).rejects.toThrow(/^Forbidden$/)
    expect(await list(s)).toHaveLength(1)
  })

  it('takes a report from somebody signed out, without account or campaign', async () => {
    const t = await n.table(s)
    await n.asRole('anon')
    expect(await send(s, report({ campaign: t.c }))).toEqual({ accepted: true })
    const [item] = await list(s)
    expect(item).toMatchObject({ times: 1, people: 0, names: [] })
    expect(await detail(s, item!.id)).toMatchObject({
      people: [{ name: null, account: false, times: 1 }],
      campaigns: [],
    })
  })

  it('names the account that is signed in, and its campaign only when it is theirs', async () => {
    const t = await n.table(s)
    const other = await n.table(s)
    for (const [campaign, names] of [
      [t.c, ['La Puerta de Sal']],
      [other.c, []],
      ['nada', []],
    ] as const) {
      await clear()
      await n.asUser(t.bruna)
      // What the report says about who it is counts for nothing.
      await send(s, report({ campaign, user_id: t.dm, account: t.dm }))
      const rows = await n.system(`select user_id from ${priv(s)}.failure_reports`)
      expect(rows).toEqual([{ user_id: t.bruna }])
      const [item] = await list(s)
      expect((await detail(s, item!.id)).campaigns).toEqual(names)
    }
    await clear()
    await n.asUser(t.bruna)
    // Of somebody else, it is not taken; from before anybody signed in, it is of nobody.
    for (const by of [t.dm, randomUUID(), 'nada'])
      expect(await send(s, report({ campaign: t.c, by }))).toEqual({ accepted: null })
    expect(await n.system(`select 1 from ${priv(s)}.failure_reports`)).toEqual([])
    await n.asRole('anon')
    expect(await send(s, report({ by: t.bruna }))).toEqual({ accepted: null })
    await n.asUser(t.bruna)
    await send(s, report({ campaign: t.c, by: null }))
    expect(await n.system(`select user_id, campaign_id from ${priv(s)}.failure_reports`)).toEqual([
      { user_id: null, campaign_id: null },
    ])
  })
})

describe.each(schemas)('%s: what is kept', (s) => {
  beforeEach(clear)

  it.each([
    ['an id that is not one', report({ id: 'x' })],
    ['a kind outside the list', report({ kind: 'other' })],
    ['a screen with an id', report({ place: '/campaign/5d537803/shops' })],
    ['a screen with a query', report({ place: '/admin?tab=ai' })],
    ['an operation with words', report({ operation: 'Comprar la espada' })],
    ['a code that is not one', report({ code: 'no es un código' })],
    ['a cause without end', report({ cause: 'x'.repeat(161) })],
    ['a build that is not one', report({ build: '<b>1</b>' })],
    ['a device outside the list', report({ device: 'Mozilla/5.0' })],
    ['a browser outside the list', report({ browser: null })],
    ['no hour', report({ at: 'ayer' })],
    ['a report without end', report({ trace: 'x'.repeat(30_000) })],
    ['a problem without words', report({ kind: 'told', note: '  ' })],
  ])('refuses %s', async (_, body) => {
    const who = await n.user('bad')
    await n.asUser(who)
    await expect(send(s, body)).rejects.toThrow(/^Invalid request$/)
    await n.asRole('anon')
    await expect(send(s, body)).rejects.toThrow(/^Invalid request$/)
    expect(await list(s)).toEqual([])
  })

  it('refuses what is no object', async () => {
    await n.asRole('anon')
    for (const body of ['[]', '7', 'null', '"x"'])
      await expect(n.db.query(`select ${s}.report_failure($1::jsonb)`, [body])).rejects.toThrow(
        /^Invalid request$/,
      )
  })

  it('takes out addresses, ids and what is not a plain letter, and cuts what is long', async () => {
    const id = randomUUID()
    await n.asRole('anon')
    await send(
      s,
      report({
        error: `No\tcampaign ${id} of ana@example.com ${'y'.repeat(400)}`,
        trace: `a\nb ${'é'.repeat(3000)} c${'d'.repeat(3000)}`,
      }),
    )
    const [row] = await n.system<{ error: string; trace: string }>(
      `select error, trace from ${priv(s)}.failure_reports`,
    )
    expect(row!.error).toMatch(/^No campaign :id of \(address\) y+$/)
    expect(row!.error).toHaveLength(300)
    expect(row!.trace).toMatch(/^a\nb +cd+$/)
    expect(row!.trace).toHaveLength(2500)
  })

  it('counts one report once however often it arrives, and lets it bring its words later', async () => {
    const who = await n.user('twice')
    const other = await n.user('other')
    const body = report()
    await n.asUser(who)
    await send(s, body)
    await send(s, body)
    await n.asUser(other)
    await send(s, { ...body, note: 'De otra persona' })
    await n.asRole('anon')
    await send(s, { ...body, note: 'De nadie' })
    await n.asUser(who)
    await send(s, { ...body, note: '  Había tocado el arco\npara equiparlo ' })
    await send(s, { ...body, note: 'Otra cosa' })
    const [item] = await list(s)
    expect(item).toMatchObject({ times: 1, people: 1 })
    expect((await detail(s, item!.id)).notes).toMatchObject([
      { note: 'Había tocado el arco\npara equiparlo' },
    ])
  })

  it('shows the same failure once, with how many times and to whom', async () => {
    const [ana, leo] = [await n.user('ana'), await n.user('leo')]
    await n.asUser(ana)
    await send(s, report())
    // Another build and browser word it otherwise: the cause is the same.
    await send(s, report({ error: 'other words', build: build(old + 9), device: 'Android' }))
    await n.asUser(leo)
    await send(s, report())
    await send(s, report({ place: '/campaign/:id/shops' }))
    await send(s, report({ kind: 'told', cause: undefined, note: 'El veneno no se quita' }))
    await send(s, report({ kind: 'told', cause: undefined, note: 'El veneno no se quita' }))
    const found = await list(s)
    expect(found.map(({ kind, times, people }) => [kind, times, people]).sort()).toEqual([
      ['crash', 1, 1],
      ['crash', 3, 2],
      ['told', 1, 1],
      ['told', 1, 1],
    ])
    expect(found.find(({ kind }) => kind === 'told')!.note).toBe('El veneno no se quita')
    const most = await detail(s, found.find(({ times }) => times === 3)!.id)
    expect(most).toMatchObject({ times: 3 })
    expect((most.people as Row[]).map(({ times }) => times)).toEqual([2, 1])
    expect(most.devices).toEqual([
      { device: 'iPhone', browser: 'Safari', installed: true },
      { device: 'Android', browser: 'Safari', installed: true },
    ])
    await n.asUser(boss)
    expect(await n.scalar<number>(`select ${s}.admin_count_failures() result`)).toBe(4)
  })

  it('keeps the hour of the device within the last week', async () => {
    await n.asRole('anon')
    const day = 86_400_000
    await send(s, report({ at: Date.now() + 30 * day }))
    await send(s, report({ at: Date.now() - 30 * day }))
    const [row] = await n.system<{ ahead: boolean; days: number }>(
      `select max(happened_at) > now() ahead,
          round(extract(epoch from now() - min(happened_at)) / 86400)::int days from ${priv(s)}.failure_reports`,
    )
    expect(row).toEqual({ ahead: false, days: 7 })
  })

  it('stops at the limit of an account, and at the limit of everybody signed out', async () => {
    const who = await n.user('loop')
    const calm = await n.user('calm')
    const flood = async (limit: number) => {
      for (let i = 0; i < limit; i += 1) expect(await send(s, report())).toEqual({ accepted: true })
      expect(await send(s, report())).toEqual({ accepted: false })
    }
    await n.asUser(who)
    await flood(40)
    await n.asUser(calm)
    expect(await send(s, report())).toEqual({ accepted: true })
    await n.asRole('anon')
    await flood(60)
    await n.asUser(calm)
    expect(await send(s, report())).toEqual({ accepted: true })
    // Tomorrow it counts again.
    await n.system(
      `update ${priv(s)}.failure_reports set received_at = received_at - interval '25 hours'`,
    )
    await n.asUser(who)
    expect(await send(s, report())).toEqual({ accepted: true })
  })

  it('keeps the newest 500 of one that never stops', async () => {
    await n.asRole('anon')
    await send(s, report())
    await n.system(
      `insert into ${priv(s)}.failure_reports(id, failure_id, happened_at, received_at, build, device, browser)
        select gen_random_uuid(), f.id, now() - make_interval(hours => g), now() - interval '2 hours', 'local', 'Mac', 'Edge'
          from ${priv(s)}.failures f, generate_series(1, 520) g`,
    )
    await n.asRole('anon')
    // The newest by this clock: one that says it is old is counted as any other.
    await send(s, report({ at: Date.now() - 6 * 86_400_000 }))
    expect(await list(s)).toMatchObject([{ times: 500 }])
    await n.asRole('anon')
    for (let i = 0; i < 70; i += 1) await send(s, report({ at: Date.now() - 6 * 86_400_000 }))
    expect(
      await n.value<number>(
        `select count(*)::int result from ${priv(s)}.failure_reports where received_at > now() - interval '1 hour'`,
      ),
    ).toBe(60)
  })

  it('keeps so many of an account and of everybody signed out, however different', async () => {
    const who = await n.user('many')
    const other = await n.user('few')
    await n.asUser(other)
    await send(s, report())
    const fill = async (user: string | null, count: number) => {
      await n.system(
        `with made as (insert into ${priv(s)}.failures(signature, kind, place, first_at, last_at)
            select md5(gen_random_uuid()::text), 'crash', '/', now(), now() from generate_series(1, $2) returning id)
          insert into ${priv(s)}.failure_reports(id, failure_id, user_id, happened_at, received_at, build, device, browser)
          select gen_random_uuid(), id, $1, now(), now() - interval '2 days', 'local', 'Mac', 'Edge' from made`,
        [user, count],
      )
      if (user) await n.asUser(user)
      else await n.asRole('anon')
      for (let i = 0; i < 3; i += 1) await send(s, report({ cause: `E:${i}` }))
      return n.value<number>(
        `select count(*)::int result from ${priv(s)}.failure_reports where user_id is not distinct from $1`,
        [user],
      )
    }
    expect(await fill(who, 400)).toBe(300)
    expect(await fill(null, 1200)).toBe(1000)
    expect(
      await n.value<number>(
        `select count(*)::int result from ${priv(s)}.failure_reports where user_id = $1`,
        [other],
      ),
    ).toBe(1)
  })
})

describe.each(schemas)('%s: resolved', (s) => {
  beforeEach(clear)
  const happen = async (over: Row) => {
    await n.asRole('anon')
    await send(s, report(over))
  }
  const open = async () => (await list(s))[0]!.resolved_at === null
  const later = { at: Date.now() + 60_000 }

  it('opens again on a newer build, and not on the one it was seen on or an older one', async () => {
    await happen({})
    const [item] = await list(s)
    await resolve(s, item!.id)
    expect(await open()).toBe(false)
    await n.asUser(boss)
    expect(await n.scalar<number>(`select ${s}.admin_count_failures() result`)).toBe(0)
    for (const at of [old, old - 1]) {
      await happen({ ...later, build: build(at) })
      expect(await open()).toBe(false)
    }
    // A build that does not say when it was made, or says a day to come, proves nothing.
    for (const strange of ['dev', 'a-zzzzzzzzz', build(Date.now() + 86_400_000)]) {
      await happen({ ...later, build: strange })
      expect(await open()).toBe(false)
    }
    await resolve(s, item!.id)
    await happen({ ...later, build: build(old + 1) })
    expect(await list(s)).toMatchObject([{ id: item!.id, resolved_at: null, times: 7 }])
  })

  it('does not open for something that happened before and arrived late', async () => {
    await happen({ at: Date.now() - 5000 })
    await resolve(s, (await list(s))[0]!.id)
    await happen({ at: Date.now() - 60_000, build: build(old + 1) })
    expect(await open()).toBe(false)
  })

  it('opens again for the server whatever the build, and by hand', async () => {
    await happen({ kind: 'server', operation: 'rpc/buy_item', code: '57014' })
    const [item] = await list(s)
    await resolve(s, item!.id)
    await happen({ ...later, kind: 'server', operation: 'rpc/buy_item', code: '57014' })
    expect(await open()).toBe(true)
    await resolve(s, item!.id)
    await resolve(s, item!.id, false)
    expect(await open()).toBe(true)
  })

  it('says so when the failure is not there', async () => {
    await expect(resolve(s, randomUUID())).rejects.toThrow(/^Failure not found$/)
    await expect(detail(s, randomUUID())).rejects.toThrow(/^Failure not found$/)
  })
})

describe('the mail', () => {
  beforeEach(clear)
  const happen = async (s: Schema, over: Row = {}) => {
    await n.asRole('anon')
    await send(s, report(over))
  }

  it('is asked for once a failure is new, in production and not in PRE', async () => {
    await happen('pre')
    expect(await wakes()).toEqual([])
    await happen('public')
    expect(await wakes()).toEqual(['failure-mail'])
    expect((await claim('pre'))!.items).toEqual([])
    const mail = await claim('public')
    expect(mail!.to).toEqual([n.emails.get(boss)])
    expect(mail!.items).toEqual([
      {
        id: expect.any(String) as unknown,
        kind: 'crash',
        place: '/campaign/:id/inventory',
        device: 'iPhone',
        browser: 'Safari',
        build: build(old),
        at: expect.any(String) as unknown,
      },
    ])
    // Leased: a second run has nothing to do.
    expect((await claim('public'))!.items).toEqual([])
    await settle('public', [{ id: mail!.items[0]!.id, sent: true }])
    await happen('public')
    expect(await wakes()).toEqual(['failure-mail'])
    expect((await claim('public'))!.items).toEqual([])
  })

  it('names nobody, no campaign and no word of theirs', async () => {
    const t = await n.table('public')
    await n.asUser(t.bruna)
    await send('public', report({ kind: 'told', note: 'Ilse no puede', campaign: t.c }))
    const text = JSON.stringify((await claim('public'))!.items)
    for (const word of ['Ilse', t.bruna, t.c, 'La Puerta de Sal']) expect(text).not.toContain(word)
  })

  it('needs the wake token, and only the sender may ask', async () => {
    await happen('public')
    expect(await n.service('public', 'failure_mail_claim($1)', ['0'.repeat(64)])).toBeNull()
    await expect(
      n.service('public', 'failure_mail_settle($1,$2)', ['0'.repeat(64), '[]']),
    ).rejects.toThrow(/^Forbidden$/)
    const wake = await n.token('public')
    for (const who of [() => n.asRole('anon'), () => n.asUser(boss)]) {
      await who()
      await expect(n.db.query('select public.failure_mail_claim($1)', [wake])).rejects.toThrow(
        /permission denied/,
      )
    }
  })

  it('writes five a day at most, and tries again what did not leave', async () => {
    const people: string[] = []
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) people.push(await n.user(name))
    for (const [i, who] of people.entries()) {
      await n.asUser(who)
      await send('public', report({ cause: `E:${i}` }))
    }
    const first = (await claim('public'))!.items
    expect(first).toHaveLength(5)
    await settle(
      'public',
      first.map(({ id }, i) => ({ id, sent: i > 0 })),
    )
    // Four left: there is room for one, and the one that failed is the oldest.
    const second = (await claim('public'))!.items
    expect(second.map(({ id }) => id)).toEqual([first[0]!.id])
    await settle('public', [{ id: second[0]!.id, sent: true }])
    expect((await claim('public'))!.items).toEqual([])
    await n.system(`update private.failures set mailed_at = mailed_at - interval '25 hours'`)
    expect((await claim('public'))!.items).toHaveLength(2)
  })

  it('leaves room for the rest when one account, or nobody known, reports without end', async () => {
    const [loud, calm] = [await n.user('loud'), await n.user('calm')]
    for (let i = 0; i < 6; i += 1) await happen('public', { cause: `open:${i}` })
    await n.asUser(loud)
    for (let i = 0; i < 6; i += 1)
      await send('public', report({ kind: 'told', note: `Otra ${i}`, cause: undefined }))
    await n.asUser(calm)
    await send('public', report({ cause: 'E:real', place: '/campaign/:id/shops' }))
    // However many of nobody wait before it.
    await n.system(
      `with made as (insert into private.failures(signature, kind, place, first_at, last_at, mail_asked_at)
          select md5(gen_random_uuid()::text), 'crash', '/', now(), now(), now() - interval '5 hours'
            from generate_series(1, 600) returning id)
        insert into private.failure_reports(id, failure_id, happened_at, build, device, browser)
        select gen_random_uuid(), id, now(), 'local', 'Mac', 'Edge' from made`,
    )
    const { items } = (await claim('public'))!
    expect(items.map(({ kind, place }) => `${kind} ${place}`)).toEqual([
      'told /campaign/:id/inventory',
      'told /campaign/:id/inventory',
      'crash /campaign/:id/shops',
      'crash /',
    ])
    await settle(
      'public',
      items.map(({ id }) => ({ id, sent: true })),
    )
    expect((await claim('public'))!.items).toEqual([])
    // A share that was taken stays taken, whoever has the same failure afterwards.
    await n.asUser(loud)
    for (let i = 0; i < 6; i += 1) await send('public', report({ cause: `open:${i}` }))
    expect((await claim('public'))!.items).toEqual([])
    // And it names the account no longer than the day it is for.
    expect(await n.system(`select 1 from private.failures where mail_share = '${loud}'`)).toEqual(
      [],
    )
    await n.system(`update private.failures set mailed_at = mailed_at - interval '25 hours'`)
    await claim('public')
    expect(
      await n.system(
        `select 1 from private.failures where mail_share is not null and mailed_at < now() - interval '1 day'`,
      ),
    ).toEqual([])
  })

  it('gives up after five tries or a day, and the timer asks only while one waits', async () => {
    const tick = async () => {
      await n.system('delete from net.calls')
      await n.system('select private.failure_mail_tick()')
      return (await wakes()).length
    }
    expect(await tick()).toBe(0)
    await happen('public')
    expect(await tick()).toBe(1)
    for (let i = 0; i < 5; i += 1) {
      const [item] = (await claim('public'))!.items
      expect(await tick()).toBe(0)
      await settle('public', [{ id: item!.id, sent: false }])
    }
    expect(await tick()).toBe(0)
    expect((await claim('public'))!.items).toEqual([])
    await happen('public', { cause: 'E:late' })
    await n.system(`update private.failures set mail_asked_at = now() - interval '25 hours'`)
    expect(await tick()).toBe(0)
    expect((await claim('public'))!.items).toEqual([])
  })

  it('writes again when a resolved one comes back, and not about one resolved before its mail', async () => {
    const who = await n.user('back')
    const happens = async (over: Row = {}) => {
      await n.asUser(who)
      await send('public', report(over))
    }
    await happens()
    await settle('public', [{ id: (await claim('public'))!.items[0]!.id, sent: true }])
    await resolve('public', (await list('public'))[0]!.id)
    await happens({ at: Date.now() + 60_000, build: build(old + 1) })
    expect((await claim('public'))!.items).toHaveLength(1)
    await clear()
    await happens()
    await resolve('public', (await list('public'))[0]!.id)
    expect((await claim('public'))!.items).toEqual([])
  })

  it('never keeps a report from being written', async () => {
    await n.asSystem()
    await n.db.exec('alter function net.http_post(text,jsonb,jsonb,jsonb,integer) rename to gone')
    await n.db.exec(
      `create function net.http_post(url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds integer)
        returns bigint language plpgsql as $$ begin raise exception 'down'; end $$`,
    )
    try {
      await happen('public')
      expect(await list('public')).toHaveLength(1)
    } finally {
      await n.asSystem()
      await n.db.exec('drop function net.http_post(text,jsonb,jsonb,jsonb,integer)')
      await n.db.exec('alter function net.gone(text,jsonb,jsonb,jsonb,integer) rename to http_post')
    }
  })
})

// PRE first: deleting an account in production removes the Auth user they share.
describe.each(['pre', 'public'] as const)('%s: account data', (s) => {
  beforeEach(clear)

  it('exports my own reports and nobody else’s, and deletion takes them with it', async () => {
    const t = await n.table(s)
    const [ana, leo] = [t.bruna, await n.user('leo')]
    await n.asUser(ana)
    await send(s, report({ note: 'De Ana', campaign: t.c }))
    await n.asUser(leo)
    await send(s, report({ note: 'De Leo' }))
    await n.asUser(ana)
    const mine = await n.scalar<{ failure_reports: Row[] }>(`select ${s}.export_my_data() result`)
    expect(mine.failure_reports).toMatchObject([
      {
        note: 'De Ana',
        kind: 'crash',
        screen: '/campaign/:id/inventory',
        campaign_name: 'La Puerta de Sal',
        device: 'iPhone',
        installed: true,
      },
    ])
    expect(JSON.stringify(mine.failure_reports)).not.toContain('De Leo')
    const key = randomUUID()
    await n.db.query(`select ${s}.prepare_account_deletion($1)`, [key])
    await n.scalar(`select ${s}.delete_my_account('DELETE', $1) result`, [key])
    expect(await n.system(`select user_id from ${priv(s)}.failure_reports`)).toEqual([
      { user_id: leo },
    ])
  })

  it('forgets reports after 90 days, and the failures that have none left', async () => {
    await n.asRole('anon')
    for (const cause of ['E:old', 'E:both', 'E:new']) await send(s, report({ cause }))
    const age = `received_at = now() - interval '91 days', happened_at = now() - interval '91 days'`
    await n.system(`update ${priv(s)}.failure_reports set ${age}`)
    await n.system(`update ${priv(s)}.failures set last_at = now() - interval '91 days'`)
    await n.asRole('anon')
    await send(s, report({ cause: 'E:both' }))
    await n.asSystem()
    const pruned = await n.scalar<Row>(`select ${priv(s)}.prune_stale_rows() result`)
    expect(pruned).toMatchObject({ failure_reports: 3, failures: 2 })
    expect(await list(s)).toMatchObject([{ times: 1 }])
  })
})

it('can be applied again without a change', async () => {
  const bodies = () =>
    n.value(
      `select string_agg(pg_get_functiondef(p.oid), '' order by p.oid::regprocedure::text) result from pg_proc p
        where p.proname in ('delete_my_account','export_my_data','prune_stale_rows') or p.proname like '%failure%'`,
    )
  const before = await bodies()
  await n.asSystem()
  for (const file of files) await n.db.exec(sqlOf(file))
  expect(await bodies()).toBe(before)
})

// Last: it replaces PRE.
it('a PRE refresh copies no failure', async () => {
  await clear()
  await n.asRole('anon')
  await send('public', report())
  await n.asSystem()
  await n.db.exec('begin isolation level repeatable read')
  const { tables: copied } = await n.scalar<{ tables: { source: string; schemaOnly: boolean }[] }>(
    'select pre_admin.refresh(true,false) result',
  )
  await n.db.exec('commit')
  for (const name of tables)
    expect(copied.find((r) => r.source === `private.${name}`)).toMatchObject({ schemaOnly: true })
  expect(await list('pre')).toEqual([])
  expect(await wakes()).toEqual(['failure-mail'])
})
