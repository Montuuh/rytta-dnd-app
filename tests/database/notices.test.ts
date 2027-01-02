import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { allowedEndpoint } from '../../supabase/functions/_shared/push/core.ts'
import {
  all,
  authKey,
  endpoint,
  files,
  keyPair,
  openNotices,
  p256dh,
  priv,
  schemas,
  sqlOf,
  type Device,
  type Notices,
  type Schema,
} from './notices-fixture.ts'

// RYT-264: devices, sending and keys of the notices, in production and in PRE. PGlite holds one
// connection: two runs of the sender at once, and the locks, are covered in turns only.
let n: Notices
let closed: Record<string, unknown>
beforeAll(async () => {
  n = await openNotices()
  closed = { ...n.applied }
  await n.open()
}, 300_000)
afterAll(() => n.db.close())

const forbidden = /^Forbidden$/
const unknown = /^Unknown device$/
const invalid = /^Invalid subscription$/
const unsupported = /^Unsupported push service$/
const invalidRequest = /^Invalid request$/
const denied = /permission denied/
const none = { turn: false, gift: false, next: false, join: false, show: false }

type Table = Awaited<ReturnType<Notices['table']>>
const set = (s: Schema, device: string, changes: unknown) =>
  n.scalar<Device>(`select ${s}.set_push_device($1,$2) result`, [device, JSON.stringify(changes)])
const mute = (s: Schema, device: string, muted: boolean | null) =>
  n.scalar<Device>(`select ${s}.mute_push_device($1,$2) result`, [device, muted])
const remove = (s: Schema, device: string) =>
  n.db.query(`select ${s}.remove_push_device($1)`, [device])
const presence = (s: Schema, device: string, on: boolean | null) =>
  n.db.query(`select ${s}.push_presence($1,$2)`, [device, on])
const config = (s: Schema) =>
  n.scalar<{ open: boolean; public_key: string | null }>(`select ${s}.get_push_config() result`)
const devices = (s: Schema, who: string) =>
  n.system(`select * from ${priv(s)}.push_devices where user_id = $1 order by seen_at, id`, [who])
const gate = (value: string, pilots: string[] = []) =>
  n.system(`update private.push_settings set open_from = $1::timestamptz, pilots = $2::uuid[]`, [
    value,
    pilots,
  ])
const give = (s: Schema, t: Table, amount = 5) =>
  n.gold(s, t.c, t.dm, [[t.characters.Bruna!, amount]])
const outbox = (s: Schema, assignment: string, c: string) =>
  n.system(`update ${priv(s)}.push_outbox set ${assignment} where campaign_id = $1`, [c])

describe('the gate', () => {
  it('production applies closed and PRE open', () => {
    expect(closed).toEqual({ public: 'closed', pre: 'open' })
  })

  it('closed: nothing is offered, registered or queued, except for a pilot', async () => {
    const t = await n.table('public')
    const phone = await n.phone('public', t.sael)
    await gate('infinity', [t.bruna])
    try {
      await n.asUser(t.sael)
      expect(await config('public')).toEqual({ open: false, public_key: null })
      await expect(n.register('public', n.subscription('public'), all)).rejects.toThrow(/^Closed$/)
      await expect(set('public', phone, { turn: true })).rejects.toThrow(/^Closed$/)
      await expect(mute('public', phone, true)).rejects.toThrow(/^Closed$/)
      await n.asUser(t.bruna)
      expect(await config('public')).toEqual({ open: true, public_key: n.keys.public.publicKey })
      await n.phone('public', t.bruna)
      await n.gold('public', t.c, t.dm, [
        [t.characters.Bruna!, 5],
        [t.characters.Sael!, 5],
      ])
      expect((await n.notices('public', t.c)).map((x) => x.user_id)).toEqual([t.bruna])
      // Closed for the pilot too before it leaves: not sent.
      await gate('infinity')
      expect(await n.sent('public', t.c)).toEqual([])
      expect((await n.notices('public', t.c))[0]).toMatchObject({ reason: 'off' })
      // Stopping is always possible.
      await n.asUser(t.sael)
      await remove('public', phone)
      expect(await devices('public', t.sael)).toEqual([])
    } finally {
      await gate('2020-01-01')
    }
  })

  it('reads as closed while there is no key', async () => {
    const who = await n.user('early')
    const sub = n.subscription('pre')
    await n.system('update pre_private.push_settings set vapid_public = null')
    try {
      await n.asUser(who)
      expect(await config('pre')).toEqual({ open: false, public_key: null })
      await expect(n.register('pre', sub, all)).rejects.toThrow(invalid)
    } finally {
      await n.system('update pre_private.push_settings set vapid_public = $1', [
        n.keys.pre.publicKey,
      ])
    }
  })
})

describe.each(schemas)('who can do what in %s', (s) => {
  const calls = (device: string): (() => Promise<unknown>)[] => [
    () => config(s),
    () => n.register(s, n.subscription(s), all),
    () => set(s, device, { turn: false }),
    () => mute(s, device, true),
    () => remove(s, device),
    () => presence(s, device, true),
  ]
  const sender = (token: string): [string, unknown[]][] => [
    [`select ${s}.push_claim($1,20) result`, [token]],
    [`select ${s}.push_settle($1,'[]') result`, [token]],
    [`select ${s}.push_sender_keys($1) result`, [token]],
    [`select ${s}.push_store_sender_keys($1,'{}') result`, [token]],
  ]

  it('anon and service_role execute none of the person functions', async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna)
    for (const role of ['anon', 'service_role'] as const) {
      await n.asRole(role)
      for (const call of calls(device)) await expect(call(), role).rejects.toThrow(denied)
    }
    expect(await devices(s, t.bruna)).toHaveLength(1)
  })

  it('any account keeps its own device, with a role in a campaign or without', async () => {
    const t = await n.table(s)
    for (const who of [t.outsider, t.bruna, t.dm]) {
      await n.asUser(who)
      const made = await n.register(s, n.subscription(s), { turn: true })
      expect(made).toEqual({ id: made.id, switches: { ...none, turn: true }, muted_until: null })
      expect((await set(s, made.id, { gift: true, turn: false, language: 'en' })).switches).toEqual(
        {
          ...none,
          gift: true,
        },
      )
      expect((await mute(s, made.id, true)).muted_until).toEqual(expect.any(String))
      expect((await mute(s, made.id, false)).muted_until).toBeNull()
      await presence(s, made.id, true)
      expect((await devices(s, who))[0]).toMatchObject({
        language: 'en',
        time_zone: 'Europe/Madrid',
      })
      await n.asUser(who)
      await remove(s, made.id)
      expect(await devices(s, who)).toEqual([])
    }
  })

  it("another person's device answers as one that does not exist, whoever asks", async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna)
    const before = await devices(s, t.bruna)
    for (const who of [t.dm, t.sael, t.outsider])
      for (const target of [device, randomUUID()]) {
        await n.asUser(who)
        for (const call of calls(target).slice(2)) await expect(call()).rejects.toThrow(unknown)
      }
    expect(await devices(s, t.bruna)).toEqual(before)
  })

  it('an OAuth token is refused everything', async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna)
    await n.asUser(t.bruna, { client_id: randomUUID() })
    for (const call of calls(device)) await expect(call()).rejects.toThrow(forbidden)
    await n.db.query("select set_config('request.jwt.claims', 'not json', false)")
    for (const call of calls(device)) await expect(call()).rejects.toThrow(forbidden)
  })

  it('registers only for a live sign-in of the same account', async () => {
    const who = await n.user('signed')
    const other = await n.user('other')
    for (const session_id of [undefined, null, '', 'x', randomUUID(), n.sessions.get(other)]) {
      await n.asUser(who, { session_id })
      await expect(n.register(s, n.subscription(s), all)).rejects.toThrow(forbidden)
    }
    expect(await devices(s, who)).toEqual([])
  })

  it('the functions of the sender are for service_role alone, and answer nothing without the token', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await give(s, t)
    const real = await n.token(s)
    for (const role of ['anon', 'authenticated'] as const) {
      for (const [sql, args] of sender(real)) {
        if (role === 'anon') await n.asRole('anon')
        else await n.asUser(t.bruna)
        await expect(n.db.query(sql, args), role).rejects.toThrow(denied)
      }
    }
    const other = await n.token(s === 'pre' ? 'public' : 'pre')
    const before = await n.system(`select * from ${priv(s)}.push_outbox where campaign_id = $1`, [
      t.c,
    ])
    for (const wrong of [null, '', 'x', real.slice(1), other])
      for (const [sql] of sender(real)) {
        await n.asRole('service_role')
        expect((await n.scalar(sql, [wrong])) || null).toBeNull()
      }
    expect(
      await n.system(`select * from ${priv(s)}.push_outbox where campaign_id = $1`, [t.c]),
    ).toEqual(before)
    expect((await n.claim(s, 50)).some((x) => x.campaign.id === t.c)).toBe(true)
  })

  it('no role reaches a table, a helper, Vault or the way out', async () => {
    const tables = ['push_settings', 'push_devices', 'push_outbox'].map((x) => `${priv(s)}.${x}`)
    expect(
      await n.system(
        `select r.rolname, t.name, p.privilege from pg_roles r, unnest($1::text[]) t(name),
            unnest(array['select','insert','update','delete','truncate','references','trigger']) p(privilege)
          where r.rolname in ('anon', 'authenticated', 'service_role')
            and has_table_privilege(r.rolname, t.name, p.privilege)`,
        [tables],
      ),
    ).toEqual([])
    expect(
      await n.system(
        `select 1 from pg_class where oid = any($1::regclass[]) and not relrowsecurity`,
        [tables],
      ),
    ).toEqual([])
    const helpers = await n.system<Record<string, unknown>>(
      `select p.proname, p.prosecdef, p.provolatile::text kind, p.proconfig, pg_get_functiondef(p.oid) def,
          (select bool_or(has_function_privilege(r.rolname, p.oid, 'execute')) from pg_roles r
            where r.rolname in ('anon', 'authenticated', 'service_role')) reachable
         from pg_proc p where p.pronamespace = $1::regnamespace and p.proname like 'push!_%' escape '!'`,
      [priv(s)],
    )
    expect(helpers.length).toBeGreaterThan(28)
    for (const helper of helpers) {
      expect(helper, String(helper.proname)).toMatchObject({ reachable: false })
      expect(helper.proconfig).toContain('search_path=""')
      if (s === 'pre') expect(helper.def).not.toMatch(/\bpublic\.|\bprivate\./)
      else expect(helper.def).not.toMatch(/\bpre(_private)?\./)
    }
    // Every function that names Vault or the way out runs as its owner, and these are all of them.
    const reaching = await n.system<{ fn: string; prosecdef: boolean }>(
      `select p.proname fn, p.prosecdef from pg_proc p
        where p.pronamespace in ($1::regnamespace, $2::regnamespace) and p.prosrc ~ '\\m(vault|net)\\.' order by 1`,
      [s, priv(s)],
    )
    expect(reaching).toEqual(
      [
        // RYT-276: the mail about failures leaves the same way.
        'failure_mail_wake',
        // RYT-301: calls the project itself, to keep its connections open.
        'keep_awake',
        'push_pair',
        'push_renew_keys',
        'push_store_sender_keys',
        'push_wake',
      ].map((fn) => ({
        fn,
        prosecdef: true,
      })),
    )
    // What reads a pair or an address and can be executed by somebody is only for the sender.
    const answering = await n.system<{ proname: string; who: string[] }>(
      `select p.proname, array(select r.rolname::text from pg_roles r where r.rolname in ('anon','authenticated','service_role')
            and has_function_privilege(r.rolname, p.oid, 'execute')) who
         from pg_proc p where p.pronamespace = $1::regnamespace
          and (p.proname like 'push!_%' escape '!' or p.proname like '%!_push!_%' escape '!') order by 1`,
      [s],
    )
    const person = ['authenticated']
    expect(Object.fromEntries(answering.map((x) => [x.proname, x.who]))).toEqual({
      get_push_config: person,
      mute_push_device: person,
      push_claim: ['service_role'],
      push_presence: person,
      push_sender_keys: ['service_role'],
      push_settle: ['service_role'],
      push_store_sender_keys: ['service_role'],
      register_push_device: person,
      remove_push_device: person,
      set_push_device: person,
    })
  })
})

describe.each(schemas)('registering a browser in %s', (s) => {
  const tail = '/abc_DEF-123:x?y=1&z=%2F'
  const good = [
    `https://fcm.googleapis.com/fcm/send/aa:bb${tail}`,
    `https://updates.push.services.mozilla.com/wpush/v2${tail}`,
    `https://web.push.apple.com${tail}`,
    `https://api.sandbox.push.apple.com${tail}`,
    `https://wns2-par02p.notify.windows.com/w/?token=BQYAAA%3d%3d`,
  ]
  const bad = [
    'http://fcm.googleapis.com/fcm/send/a',
    'https://fcm.googleapis.com',
    'https://fcm.googleapis.com/',
    'https://fcm.googleapis.com:8443/a',
    'https://fcm.googleapis.com@evil.test/a',
    'https://user:pass@fcm.googleapis.com/a',
    'https://fcm.googleapis.com.evil.test/a',
    'https://evil.test/https://fcm.googleapis.com/a',
    'https://evil.test#fcm.googleapis.com/a',
    'https://evilfcm.googleapis.com/a',
    'https://push.apple.com/a',
    'https://evilpush.apple.com/a',
    'https://notify.windows.com/a',
    'https://127.0.0.1/a',
    'https://localhost/a',
    'https://FCM.googleapis.com/a',
    'https://fcm.googleapis.com/a b',
    'https://fcm.googleapis.com/a\n',
    'https://fcm.googleapis.com/a\nhttps://evil.test/',
    'https://fcm.googleapis.com/a#b',
    'https://fcm.googleapis.com\\@evil.test/a',
    ' https://fcm.googleapis.com/a',
    'javascript:alert(1)',
  ]

  it('takes the addresses of the four services and no other, as the sender does', async () => {
    const who = await n.user('addresses')
    for (const address of good) {
      expect(allowedEndpoint(address), address).not.toBeNull()
      await n.asUser(who)
      await n.register(s, n.subscription(s, { endpoint: address + randomUUID() }), all)
    }
    const many = (await devices(s, who)).length
    expect(many).toBe(good.length)
    for (const address of bad) {
      expect(allowedEndpoint(address), address).toBeNull()
      await n.asUser(who)
      await expect(
        n.register(s, n.subscription(s, { endpoint: address }), all),
        address,
      ).rejects.toThrow(unsupported)
      // The table refuses it as well, whoever writes.
      await n.asSystem()
      await expect(
        n.db.query(
          `update ${priv(s)}.push_devices set endpoint = $1 where user_id = $2 and endpoint like '%fcm%'`,
          [address, who],
        ),
        address,
      ).rejects.toThrow(/push_devices_endpoint/)
    }
    const long = `https://fcm.googleapis.com/${'a'.repeat(1000 - 27)}`
    expect(long).toHaveLength(1000)
    await n.asUser(who)
    await n.register(s, n.subscription(s, { endpoint: long }), all)
    await expect(n.register(s, n.subscription(s, { endpoint: `${long}a` }), all)).rejects.toThrow(
      invalid,
    )
    expect(allowedEndpoint(long)).not.toBeNull()
    expect(allowedEndpoint(`${long}a`)).toBeNull()
  })

  it('writes only the host of an unknown service in the log', async () => {
    const who = await n.user('logged')
    await n.asUser(who)
    const warnings: { message?: string }[] = []
    await n.db
      .query(
        `select ${s}.register_push_device($1,'es','UTC','{}')`,
        [
          JSON.stringify(
            n.subscription(s, { endpoint: 'https://push.example.test/secret-address' }),
          ),
        ],
        { onNotice: (m) => warnings.push(m) },
      )
      .catch(() => undefined)
    expect(warnings.map((w) => w.message)).toEqual([
      'push service not supported: push.example.test',
    ])
  })

  it('refuses keys, switches and languages that are not what they should be', async () => {
    const who = await n.user('keys')
    await n.asUser(who)
    for (const over of [
      { p256dh: 'short' },
      { p256dh: `${p256dh()}A` },
      { auth: 'x'.repeat(23) },
      { auth: '!'.repeat(22) },
      { vapid_public: keyPair().publicKey },
      { vapid_public: n.keys[s === 'pre' ? 'public' : 'pre'].publicKey },
    ])
      await expect(n.register(s, n.subscription(s, over), all)).rejects.toThrow(invalid)
    for (const sub of [
      null,
      'x',
      [],
      {},
      { endpoint: endpoint() },
      { ...n.subscription(s), endpoint: null },
    ])
      await expect(n.register(s, sub, all)).rejects.toThrow(invalid)
    for (const switches of [
      { turns: true },
      { turn: 'yes' },
      { turn: 1 },
      [],
      'all',
      { endpoint: 'x' },
    ])
      await expect(n.register(s, n.subscription(s), switches)).rejects.toThrow(invalidRequest)
    await expect(n.register(s, n.subscription(s), all, 'UTC', 'fr')).rejects.toThrow(invalidRequest)
    expect(await devices(s, who)).toEqual([])
    await n.asUser(who)
    const { id } = await n.register(s, n.subscription(s), {})
    for (const changes of [
      null,
      [],
      { turn: null },
      { user_id: who },
      { endpoint: 'x' },
      { muted_until: 'x' },
      { language: 'fr' },
      { language: true },
      { time_zone: 3 },
    ])
      await expect(set(s, id, changes)).rejects.toThrow(invalidRequest)
    await expect(mute(s, id, null)).rejects.toThrow(invalidRequest)
    await expect(presence(s, id, null)).rejects.toThrow(invalidRequest)
  })

  it('refreshes the same browser without touching its switches or its silence', async () => {
    const who = await n.user('again')
    const sub = n.subscription(s)
    await n.asUser(who)
    const first = await n.register(s, sub, { turn: true })
    const muted = await mute(s, first.id, true)
    const session = randomUUID()
    await n.system('insert into auth.sessions(id, user_id) values ($1,$2)', [session, who])
    await n.asUser(who, { session_id: session })
    const again = await n.register(s, sub, all, 'America/Bogota', 'en')
    expect(again).toEqual({
      id: first.id,
      switches: { ...none, turn: true },
      muted_until: muted.muted_until,
    })
    expect(await devices(s, who)).toEqual([
      expect.objectContaining({ session_id: session, language: 'en', time_zone: 'America/Bogota' }),
    ])
  })

  it('a zone the server does not know becomes UTC', async () => {
    const who = await n.user('zone')
    await n.asUser(who)
    for (const zone of ['Atlantis/Gone', "'; drop table x", '', 'x'.repeat(65)]) {
      await n.asUser(who)
      const { id } = await n.register(s, n.subscription(s), {}, zone)
      expect(
        await n.value(`select time_zone result from ${priv(s)}.push_devices where id = $1`, [id]),
      ).toBe('Etc/UTC')
    }
  })

  it('another account in the same browser takes the row clean; with other keys, nobody does', async () => {
    const t = await n.table(s)
    const sub = n.subscription(s)
    await n.asUser(t.bruna)
    const { id } = await n.register(s, sub, all)
    await mute(s, id, true)
    await mute(s, id, false)
    await give(s, t)
    expect(await n.notices(s, t.c)).toHaveLength(1)
    await n.asUser(t.sael)
    for (const over of [{ p256dh: p256dh() }, { auth: authKey() }])
      await expect(n.register(s, { ...sub, ...over }, all)).rejects.toThrow(invalid)
    expect(await devices(s, t.bruna)).toHaveLength(1)
    await n.asUser(t.sael)
    expect(await n.register(s, sub, { gift: true })).toEqual({
      id,
      switches: { ...none, gift: true },
      muted_until: null,
    })
    expect(await devices(s, t.bruna)).toEqual([])
    expect(await n.notices(s, t.c)).toEqual([])
    await n.asUser(t.bruna)
    await expect(set(s, id, { turn: true })).rejects.toThrow(unknown)
  })

  it('keeps ten devices: the eleventh takes the place of the one not seen for longest', async () => {
    const who = await n.user('many')
    const made: string[] = []
    for (let i = 0; i < 10; i++) made.push(await n.phone(s, who))
    await n.system(
      `update ${priv(s)}.push_devices set seen_at = now() - interval '3 days' where id = $1`,
      [made[4]],
    )
    made.push(await n.phone(s, who))
    const left = (await devices(s, who)).map((d) => d.id)
    expect(left).toHaveLength(10)
    expect(left).not.toContain(made[4])
    expect(left).toContain(made[10])
  })
})

describe.each(schemas)('silence and switches in %s', (s) => {
  it.each([
    // The device's own clock decides: before five it is still that night.
    ['Europe/Madrid', '2026-12-20T22:30:00Z', '2026-12-21T08:00:00.000Z'], // 23:30
    ['Europe/Madrid', '2026-12-21T00:00:00Z', '2026-12-21T08:00:00.000Z'], // 1:00
    ['Europe/Madrid', '2026-12-21T03:59:00Z', '2026-12-21T08:00:00.000Z'], // 4:59
    ['Europe/Madrid', '2026-12-21T04:00:00Z', '2026-12-22T08:00:00.000Z'], // 5:00
    ['Europe/Madrid', '2026-12-21T07:00:00Z', '2026-12-22T08:00:00.000Z'], // 8:00
    ['America/Bogota', '2026-12-21T04:30:00Z', '2026-12-21T14:00:00.000Z'], // 23:30
    ['Europe/Madrid', '2027-03-27T22:30:00Z', '2027-03-28T07:00:00.000Z'], // the clocks change that night
  ])('in %s at %s it lasts until %s', async (zone, at, until) => {
    const end = await n.value(`select ${priv(s)}.push_mute_end($1::timestamptz, $2)::text result`, [
      at,
      zone,
    ])
    expect(new Date(end).toISOString()).toBe(until)
  })

  it('drops a turn or a gift, and keeps the rest until it ends', async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna)
    const boss = await n.phone(s, t.dm)
    // One that was waiting when the silence began, and one that comes during it.
    await give(s, t)
    await n.asUser(t.bruna)
    await mute(s, device, true)
    expect(await n.sent(s, t.c)).toEqual([])
    await give(s, t)
    expect(await n.notices(s, t.c)).toEqual([
      expect.objectContaining({ kind: 'gift', reason: 'muted' }),
    ])

    await n.asUser(t.dm)
    const until = (await mute(s, boss, true)).muted_until!
    const code = await n.scalar(`select code result from ${s}.ensure_campaign_join_code($1)`, [t.c])
    await n.asUser(t.outsider)
    await n.db.query(`select ${s}.request_campaign_join($1)`, [code])
    const waiting = async () =>
      (
        await n.system<{ until: Date; state: string }>(
          `select not_before until, state from ${priv(s)}.push_outbox where campaign_id = $1 and kind = 'join'`,
          [t.c],
        )
      )[0]!
    expect(await waiting()).toEqual({ until: new Date(until), state: 'pending' })
    // Due by mistake: it goes back to wait.
    expect(await n.sent(s, t.c)).toEqual([])
    expect(await waiting()).toEqual({ until: new Date(until), state: 'pending' })
    await n.asUser(t.dm)
    await mute(s, boss, false)
    expect((await n.claim(s, 50)).filter((x) => x.campaign.id === t.c).map((x) => x.kind)).toEqual([
      'join',
    ])
  })

  it('each kind has its switch, read when written and again when sent', async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna, { turn: true, next: true, join: true })
    await give(s, t)
    expect(await n.notices(s, t.c)).toEqual([])
    await n.asUser(t.bruna)
    await set(s, device, { gift: true })
    await give(s, t)
    await n.asUser(t.bruna)
    await set(s, device, { gift: false })
    expect(await n.sent(s, t.c)).toEqual([])
    expect(await n.notices(s, t.c)).toEqual([expect.objectContaining({ reason: 'off' })])
  })
})

describe.each(schemas)('while Rytta is on the screen in %s', (s) => {
  const due = async (t: Table) => (await n.claim(s, 50)).filter((x) => x.campaign.id === t.c)
  const later = (device: string) =>
    n.system(
      `update ${priv(s)}.push_devices set on_screen_at = on_screen_at - interval '46 seconds',
          on_screen_until = on_screen_until - interval '46 seconds' where id = $1`,
      [device],
    )

  it('waits, and what came while it was in front is seen when it says so again, or goodbye', async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna)
    for (const still of [true, false]) {
      await n.asUser(t.bruna)
      await presence(s, device, true)
      const calls = await n.calls()
      await give(s, t)
      expect(await n.calls()).toBe(calls)
      expect(await due(t)).toEqual([])
      expect((await n.notices(s, t.c)).at(-1)).toMatchObject({ state: 'pending' })
      expect((await n.notices(s, t.c)).at(-1)!.wait).toBeGreaterThan(40)
      await n.asUser(t.bruna)
      await presence(s, device, still)
      expect(await n.sent(s, t.c)).toEqual([])
      expect((await n.notices(s, t.c)).at(-1)).toMatchObject({ state: 'dropped', reason: 'seen' })
    }
    // Away: the next one leaves at once, and wakes the function.
    const calls = await n.calls()
    await give(s, t)
    expect(await n.calls()).toBe(calls + 1)
    expect(await due(t)).toHaveLength(1)
  })

  it('leaves when the goodbye was lost and the 45 seconds passed', async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna)
    await n.asUser(t.bruna)
    await presence(s, device, true)
    await give(s, t)
    expect(await due(t)).toEqual([])
    await later(device)
    await outbox(s, 'not_before = now()', t.c)
    expect(await due(t)).toHaveLength(1)
  })

  it('one device never silences another, and a date waits without being taken as seen', async () => {
    const t = await n.table(s)
    const tablet = await n.phone(s, t.bruna)
    await n.phone(s, t.bruna)
    await n.asUser(t.bruna)
    await presence(s, tablet, true)
    await give(s, t)
    expect(await due(t)).toHaveLength(1)
    await n.system(
      `insert into ${priv(s)}.next_sessions(campaign_id, starts_at, time_zone) values ($1, now() + interval '9 days', 'UTC')`,
      [t.c],
    )
    await n.system(
      `insert into ${priv(s)}.push_outbox(device_id, campaign_id, kind, event_key, subject_id, facts, expires_at)
         select $1, $2, 'next', 'k', id, '{"change": "new"}', starts_at from ${priv(s)}.next_sessions where campaign_id = $2`,
      [tablet, t.c],
    )
    await n.asUser(t.bruna)
    await presence(s, tablet, true)
    expect((await due(t)).map((x) => x.kind)).toEqual([])
    await n.asUser(t.bruna)
    await presence(s, tablet, false)
    expect((await due(t)).map((x) => x.kind)).toEqual(['next'])
  })
})

describe.each(schemas)('sending in %s', (s) => {
  it('leases a row to one run at a time, turns first, at most what is asked', async () => {
    const t = await n.table(s)
    const other = await n.table(s)
    await n.phone(s, t.bruna)
    await n.system(`delete from ${priv(s)}.push_outbox`)
    for (let i = 0; i < 3; i++) await give(s, t)
    await n.asUser(other.dm)
    await n.phone(s, t.bruna)
    const first = await n.claim(s, 2)
    expect(first).toHaveLength(2)
    expect(await n.claim(s, 20)).toHaveLength(1)
    expect(await n.claim(s, 20)).toEqual([])
    // Thirty seconds later without an answer they are offered again.
    await outbox(s, "lease_until = now() - interval '1 second'", t.c)
    expect(await n.claim(s, 20)).toHaveLength(3)
    expect(await n.claim(s, -5)).toEqual([])
  })

  it('gives the sender what it needs and says so when a person has several campaigns', async () => {
    const t = await n.table(s)
    const other = await n.table(s)
    const sub = n.subscription(s)
    await n.asUser(t.bruna)
    await n.register(s, sub, all, 'UTC', 'en')
    await give(s, t)
    const [row] = await n.sent(s, t.c)
    expect(row).toEqual({
      id: expect.any(String),
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      language: 'en',
      kind: 'gift',
      campaign: { id: t.c, name: 'La Puerta de Sal', several: false },
      facts: { kind: 'gift', character_id: t.characters.Bruna },
      ttl: expect.any(Number),
    })
    expect(row!.ttl).toBeGreaterThan(21_500)
    await n.join(s, other.c, other.dm, t.bruna)
    await give(s, t)
    expect((await n.sent(s, t.c))[0]!.campaign.several).toBe(true)
  })

  it('settles each answer of a push service', async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna)
    const one = async () => {
      await give(s, t)
      return (await n.claim(s, 50)).find((x) => x.campaign.id === t.c)!.id
    }
    const row = async (id: string) =>
      (
        await n.system(
          `select state, reason, attempts, lease_until, round(extract(epoch from not_before - now()))::int wait
             from ${priv(s)}.push_outbox where id = $1`,
          [id],
        )
      )[0]
    const failures = async () =>
      (await n.system(`select failures from ${priv(s)}.push_devices where id = $1`, [device]))[0]
        ?.failures

    const sent = await one()
    await n.settle(s, [{ id: sent, outcome: 'sent' }])
    expect(await row(sent)).toMatchObject({ state: 'sent', reason: null, lease_until: null })
    // Settled is settled.
    await n.settle(s, [{ id: sent, outcome: 'gone' }])
    expect(await devices(s, t.bruna)).toHaveLength(1)

    // Retries wait longer each time, or as long as the service asks.
    const retry = await one()
    const waits: number[] = []
    for (let i = 0; i < 5; i++) {
      await n.settle(s, [{ id: retry, outcome: 'retry' }])
      waits.push((await row(retry))!.wait as number)
      await outbox(s, 'not_before = now()', t.c)
      expect((await n.claim(s, 50)).map((x) => x.id)).toContain(retry)
    }
    for (const [i, expected] of [5, 15, 45, 135, 405].entries())
      expect(Math.abs(waits[i]! - expected)).toBeLessThanOrEqual(1)
    await n.settle(s, [{ id: retry, outcome: 'retry' }])
    expect(await row(retry)).toMatchObject({ state: 'dropped', reason: 'expired', attempts: 6 })
    const asked = await one()
    await n.settle(s, [{ id: asked, outcome: 'retry', retryAfter: 120 }])
    expect(Math.abs(((await row(asked))!.wait as number) - 120)).toBeLessThanOrEqual(1)
    await outbox(s, "not_before = now(), expires_at = now() + interval '1 minute'", t.c)
    await n.claim(s, 50)
    await n.settle(s, [{ id: asked, outcome: 'retry', retryAfter: 120 }])
    expect(await row(asked)).toMatchObject({ state: 'dropped', reason: 'expired' })

    // Refused with the current key is our fault: the device stays and nothing counts against it.
    for (let i = 0; i < 6; i++) await n.settle(s, [{ id: await one(), outcome: 'refused' }])
    expect(await failures()).toBe(0)
    const refused = await one()
    await n.settle(s, [{ id: refused, outcome: 'refused' }])
    expect(await row(refused)).toMatchObject({ state: 'dropped', reason: 'refused' })
    // Four bad ones and a good one start the count again; five in a row end it.
    for (let i = 0; i < 4; i++) await n.settle(s, [{ id: await one(), outcome: 'bad' }])
    expect(await failures()).toBe(4)
    await n.settle(s, [{ id: await one(), outcome: 'sent' }])
    expect(await failures()).toBe(0)
    for (let i = 0; i < 5; i++) await n.settle(s, [{ id: await one(), outcome: 'bad' }])
    expect(await devices(s, t.bruna)).toEqual([])
    expect(await n.notices(s, t.c)).toEqual([])
  })

  it('an address that is gone, or made with a former key and refused, goes with its rows', async () => {
    const t = await n.table(s)
    for (const outcome of ['gone', 'refused'] as const) {
      const device = await n.phone(s, t.bruna)
      if (outcome === 'refused')
        await n.system(`update ${priv(s)}.push_devices set vapid_public = $2 where id = $1`, [
          device,
          keyPair().publicKey,
        ])
      await n.system(
        `update ${priv(s)}.push_devices set created_at = now() - interval '3 minutes' where id = $1`,
        [device],
      )
      await give(s, t)
      const row = (await n.claim(s, 50)).find((x) => x.campaign.id === t.c)!
      await n.settle(s, [{ id: row.id, outcome }])
      expect(await devices(s, t.bruna)).toEqual([])
      expect(await n.notices(s, t.c)).toEqual([])
    }
  })

  it('a device added a moment ago is tried again: its address may not be known yet', async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna)
    await give(s, t)
    const lease = async () => (await n.claim(s, 50)).find((x) => x.campaign.id === t.c)
    const row = (await lease())!
    await n.settle(s, [{ id: row.id, outcome: 'gone' }])
    expect(await devices(s, t.bruna)).toHaveLength(1)
    expect((await n.notices(s, t.c))[0]).toMatchObject({ state: 'pending' })
    // It is sent once the address answers.
    await n.system(`update ${priv(s)}.push_outbox set not_before = now() where id = $1`, [row.id])
    expect((await lease())!.id).toBe(row.id)
    await n.settle(s, [{ id: row.id, outcome: 'sent' }])
    expect((await n.notices(s, t.c))[0]).toMatchObject({ state: 'sent' })
    // Two minutes later, gone is gone.
    await n.system(
      `update ${priv(s)}.push_devices set created_at = now() - interval '121 seconds' where id = $1`,
      [device],
    )
    await give(s, t)
    await n.settle(s, [{ id: (await lease())!.id, outcome: 'gone' }])
    expect(await devices(s, t.bruna)).toEqual([])
    // The patch leaves alone a function that has it.
    const body = `select md5(prosrc) md5 from pg_proc where oid = '${s}.push_settle(text,jsonb)'::regprocedure`
    const patched = await n.system(body)
    await n.system(sqlOf('20270228120000_notices_new_device.sql'))
    expect(await n.system(body)).toEqual(patched)
  })

  it('ignores an answer it cannot read, or about a row nobody leased', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await give(s, t)
    const [stored] = await n.system<{ id: string }>(
      `select id from ${priv(s)}.push_outbox where campaign_id = $1`,
      [t.c],
    )
    await n.settle(s, [
      { id: stored!.id, outcome: 'sent' },
      { id: 'x', outcome: 'sent' },
      { id: randomUUID(), outcome: 'gone' },
      { outcome: 'gone' },
      {},
    ])
    expect((await n.notices(s, t.c))[0]).toMatchObject({ state: 'pending' })
    await n.claim(s, 50)
    await n.settle(s, [{ id: stored!.id, outcome: 'deleted' }])
    const wake = await n.token(s)
    for (const results of ['null', '{}', '"x"', '[null, 1, "x", []]'])
      await n.service(s, 'push_settle($1,$2)', [wake, results])
    expect((await n.notices(s, t.c))[0]).toMatchObject({ state: 'pending' })
  })

  it('an old notice is never sent, nor one whose sign-in ended', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await give(s, t)
    await outbox(s, 'expires_at = now()', t.c)
    expect(await n.sent(s, t.c)).toEqual([])
    expect((await n.notices(s, t.c))[0]).toMatchObject({ reason: 'expired' })
    await give(s, t)
    // Signing out deletes the session: nothing else is asked of the browser.
    await n.system('delete from auth.sessions where user_id = $1', [t.bruna])
    expect(await n.sent(s, t.c)).toEqual([])
    expect(await devices(s, t.bruna)).toEqual([])
  })

  /** Notices already sent to a device for a campaign, some minutes ago. */
  const past = (device: string, c: string, many: number, minutes = 5) =>
    n.system(
      `insert into ${priv(s)}.push_outbox(device_id, campaign_id, kind, event_key, state, expires_at, settled_at)
         select $1, $2, 'gift', 'old:' || gen_random_uuid(), 'sent', now(), now() - make_interval(mins => $4)
           from generate_series(1, $3)`,
      [device, c, many, minutes],
    )
  const reasons = async (c: string) =>
    (await n.notices(s, c)).filter((x) => x.state === 'dropped').map((x) => x.reason)

  it('stops at forty an hour for each device and campaign, so one table cannot silence another', async () => {
    const t = await n.table(s)
    const other = await n.table(s)
    await n.join(s, other.c, other.dm, t.bruna)
    const character = await n.own(s, other.c, t.bruna, 'Bruna')
    const device = await n.phone(s, t.bruna)
    await past(device, t.c, 39)
    await past(device, t.c, 30, 61)
    await give(s, t)
    expect(await n.sent(s, t.c)).toHaveLength(1)
    await give(s, t)
    expect(await n.sent(s, t.c)).toEqual([])
    expect(await reasons(t.c)).toEqual(['cap'])
    await n.gold(s, other.c, other.dm, [[character, 5]])
    expect(await n.sent(s, other.c)).toHaveLength(1)
  })

  it('stops at sixty an hour for each device, whatever the campaigns', async () => {
    const t = await n.table(s)
    const other = await n.table(s)
    const device = await n.phone(s, t.bruna)
    await past(device, other.c, 35)
    await past(device, t.c, 24)
    await give(s, t)
    expect(await n.sent(s, t.c)).toHaveLength(1)
    await give(s, t)
    expect(await n.sent(s, t.c)).toEqual([])
    expect(await reasons(t.c)).toEqual(['cap'])
  })

  it('a burst does not pass the limit: what is being sent now counts too', async () => {
    const t = await n.table(s)
    const other = await n.table(s)
    const device = await n.phone(s, t.bruna)
    await past(device, other.c, 25)
    await past(device, t.c, 34)
    for (let i = 0; i < 5; i++) await give(s, t)
    expect((await n.claim(s, 50)).filter((x) => x.campaign.id === t.c)).toHaveLength(1)
    // By campaign alone, and in two claims.
    const third = await n.table(s)
    const second = await n.phone(s, third.bruna)
    await past(second, third.c, 38)
    for (let i = 0; i < 4; i++) await give(s, third)
    expect((await n.claim(s, 1)).filter((x) => x.campaign.id === third.c)).toHaveLength(1)
    expect((await n.claim(s, 50)).filter((x) => x.campaign.id === third.c)).toHaveLength(1)
    // A lease that ran out without an answer no longer counts.
    await n.system(
      `delete from ${priv(s)}.push_outbox where campaign_id = $1 and state <> 'pending'`,
      [third.c],
    )
    await past(second, third.c, 39)
    await outbox(s, "lease_until = now() - interval '1 second'", third.c)
    expect((await n.claim(s, 50)).filter((x) => x.campaign.id === third.c)).toHaveLength(1)
  })

  it('over the limit nothing wakes the function, neither the event nor the minute', async () => {
    const t = await n.table(s)
    const device = await n.phone(s, t.bruna)
    await n.system(`delete from ${priv(s)}.push_outbox`)
    await past(device, t.c, 40)
    const calls = await n.calls()
    await give(s, t)
    expect((await n.notices(s, t.c)).filter((x) => x.state === 'pending')).toHaveLength(1)
    expect(await n.calls()).toBe(calls)
    await n.system(`select ${priv(s)}.push_tick()`)
    expect(await n.calls()).toBe(calls)
    expect(await reasons(t.c)).toEqual(['cap'])
    // Another of their devices is still within it: that one is worth a wake.
    await n.phone(s, t.bruna)
    await give(s, t)
    expect(await n.calls()).toBe(calls + 1)
  })

  it('says in the log that a refusal is ours to look at, without saying whose', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await give(s, t)
    const row = (await n.claim(s, 50)).find((x) => x.campaign.id === t.c)!
    const wake = await n.token(s)
    await n.asRole('service_role')
    const warnings: { message?: string }[] = []
    await n.db.query(
      `select ${s}.push_settle($1,$2)`,
      [wake, JSON.stringify([{ id: row.id, outcome: 'refused' }])],
      { onNotice: (m) => warnings.push(m) },
    )
    expect(warnings.map((w) => w.message)).toEqual([
      'notices dropped by a fault of ours, signature refused or text not composed: 1',
    ])
  })

  it('a row that cannot be read is dropped and does not stop the others', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await give(s, t)
    await outbox(s, `facts = '{"tx": "not a number"}', event_key = 'broken'`, t.c)
    await give(s, t)
    expect(await n.sent(s, t.c)).toHaveLength(1)
    expect((await n.notices(s, t.c)).find((x) => x.event_key === 'broken')).toMatchObject({
      reason: 'stale',
    })
  })
})

describe.each(schemas)('waking the function in %s', (s) => {
  const slug = s === 'pre' ? 'push-pre' : 'push'
  const last = async () =>
    (await n.system('select url, headers, body from net.calls order by id desc limit 1'))[0]

  it('once per transaction, at its own address, with a token that only wakes', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await n.phone(s, t.sael)
    const before = await n.calls()
    await n.gold(s, t.c, t.dm, [
      [t.characters.Bruna!, 5],
      [t.characters.Sael!, 5],
    ])
    expect(await n.notices(s, t.c)).toHaveLength(2)
    expect(await n.calls()).toBe(before + 1)
    expect(await last()).toEqual({
      url: `https://ekscdsmniukuxqjixapu.supabase.co/functions/v1/${slug}`,
      headers: { 'Content-Type': 'application/json', 'x-rytta-push': await n.token(s) },
      body: {},
    })
    expect((await n.token(s)).length).toBe(64)
  })

  it('the minute wakes it only when something may leave or there is no key', async () => {
    const tick = () => n.system(`select ${priv(s)}.push_tick()`)
    await n.system(`delete from ${priv(s)}.push_outbox`)
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    let before = await n.calls()
    await tick()
    expect(await n.calls()).toBe(before)
    await give(s, t)
    before = await n.calls()
    await tick()
    expect(await n.calls()).toBe(before + 1)
    // Leased: somebody is on it.
    await n.claim(s, 50)
    await tick()
    expect(await n.calls()).toBe(before + 1)
    await n.system(`delete from ${priv(s)}.push_outbox`)
    await n.system(`update ${priv(s)}.push_settings set vapid_public = null, key_asked_at = null`)
    await tick()
    await tick()
    expect(await n.calls()).toBe(before + 2)
    await n.system(
      `update ${priv(s)}.push_settings set key_asked_at = now() - interval '11 minutes'`,
    )
    await tick()
    expect(await n.calls()).toBe(before + 3)
    // The pair is still in Vault: asking for it writes its public half again.
    const wake = await n.token(s)
    expect(await n.service(s, 'push_sender_keys($1)', [wake])).toEqual(n.keys[s])
    expect(await n.value(`select vapid_public result from ${priv(s)}.push_settings`)).toBe(
      n.keys[s].publicKey,
    )
  })

  it('a fault in the reminders does not stop the sending', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await give(s, t)
    await n.system(`alter table ${priv(s)}.next_sessions rename to next_sessions_gone`)
    const before = await n.calls()
    try {
      await n.system(`select ${priv(s)}.push_tick()`)
      expect(await n.calls()).toBe(before + 1)
    } finally {
      await n.system(`alter table ${priv(s)}.next_sessions_gone rename to next_sessions`)
    }
  })
})

describe('the signing pair', () => {
  it('each environment has its own; the first one stored stays', async () => {
    expect(await n.system('select name from vault.secrets order by 1')).toEqual([
      { name: 'pre_private.push_vapid' },
      { name: 'private.push_vapid' },
    ])
    for (const s of schemas) {
      expect(await n.store(s, keyPair())).toEqual(n.keys[s])
      await n.asUser(await n.user('reader'))
      expect(await config(s)).toEqual({ open: true, public_key: n.keys[s].publicKey })
    }
  })

  it('refuses what is not a pair, and a new one replaces a lost one', async () => {
    await n.system('select pre_private.push_renew_keys()')
    expect(
      await n.system('select vapid_public, key_asked_at from pre_private.push_settings'),
    ).toEqual([{ vapid_public: null, key_asked_at: null }])
    const wake = await n.token('pre')
    expect(await n.service('pre', 'push_sender_keys($1)', [wake])).toBeNull()
    const pair = keyPair()
    const stranger = keyPair()
    for (const wrong of [
      null,
      {},
      'x',
      { publicKey: pair.publicKey },
      { publicKey: stranger.publicKey, privateJwk: pair.privateJwk },
      { publicKey: pair.publicKey, privateJwk: { ...pair.privateJwk, d: undefined } },
      { publicKey: pair.publicKey, privateJwk: { ...pair.privateJwk, crv: 'P-384' } },
    ])
      await expect(n.store('pre', wrong)).rejects.toThrow(/^Invalid keys$/)
    // What the function exports carries more than the pair: only the pair is kept.
    const full = { ...pair, privateJwk: { ...pair.privateJwk, ext: true, key_ops: ['sign'] } }
    expect(await n.store('pre', full)).toEqual(pair)
    n.keys.pre = pair
    expect(await n.value('select vapid_public result from pre_private.push_settings')).toBe(
      pair.publicKey,
    )
    expect(await n.value('select vapid_public result from private.push_settings')).toBe(
      n.keys.public.publicKey,
    )
  })
})

describe('the two environments and the migrations', () => {
  it('a device of one is nothing to the other', async () => {
    const t = await n.table('public')
    const p = await n.table('pre')
    const device = await n.phone('public', t.bruna)
    await n.asUser(t.bruna)
    await expect(set('pre', device, { turn: true })).rejects.toThrow(unknown)
    await give('public', t)
    await n.phone('pre', p.bruna)
    await give('pre', p)
    expect((await n.claim('pre', 50)).map((x) => x.campaign.id)).not.toContain(t.c)
    expect((await n.claim('public', 50)).map((x) => x.campaign.id)).not.toContain(p.c)
  })

  it('run twice without harm, and keep the gates, tokens and devices', async () => {
    const t = await n.table('public')
    await n.phone('public', t.bruna)
    const state = () =>
      n.system(
        `select (select json_agg(x) from private.push_settings x) prod, (select json_agg(x) from pre_private.push_settings x) pre,
            (select count(*)::int from private.push_devices) devices,
            (select count(*)::int from pg_trigger where tgname like 'push!_from%' escape '!') triggers,
            (select prosrc from pg_proc where oid = 'pre_admin.refresh(boolean,boolean)'::regprocedure) refresh`,
      )
    const before = await state()
    expect(before[0]).toMatchObject({ triggers: 14 })
    for (const file of Object.values(files)) {
      await n.asSystem()
      await n.db.exec(sqlOf(file))
    }
    expect(await state()).toEqual(before)
    expect(
      await n.system(
        `select 1 from pg_roles r, unnest(array['private.push_devices','pre_private.push_devices']) t(x)
          where r.rolname = 'service_role' and has_table_privilege(r.rolname, t.x, 'select')`,
      ),
    ).toEqual([])
  })

  it('stop when PRE lacks something they need', async () => {
    await n.system('alter table pre_private.quota_limits rename to quota_limits_gone')
    try {
      await expect(n.db.exec(sqlOf(files.notices))).rejects.toThrow(/Incomplete PRE prerequisites/)
    } finally {
      await n.db.exec('rollback').catch(() => undefined)
      await n.system('alter table pre_private.quota_limits_gone rename to quota_limits')
    }
    await n.system('alter table pre_private.next_sessions rename to next_sessions_gone')
    try {
      await expect(n.db.exec(sqlOf(files.observers))).rejects.toThrow(
        /Incomplete PRE prerequisites/,
      )
    } finally {
      await n.db.exec('rollback').catch(() => undefined)
      await n.system('alter table pre_private.next_sessions_gone rename to next_sessions')
    }
  })

  // Last: it replaces PRE.
  it('a PRE refresh brings no phone, keeps PRE open with a token of its own, and works', async () => {
    const t = await n.table('public')
    await n.phone('public', t.bruna)
    await give('public', t)
    await n.system(
      "update private.push_settings set open_from = 'infinity', pilots = array[$1]::uuid[]",
      [t.bruna],
    )
    const tokens = [await n.token('public'), await n.token('pre')]
    await n.asSystem()
    await n.db.exec('begin isolation level repeatable read')
    const report = (
      await n.scalar<{ tables: { source: string; schemaOnly: boolean }[] }>(
        'select pre_admin.refresh(true,false) result',
      )
    ).tables
    await n.db.exec('commit')
    for (const name of ['push_devices', 'push_outbox', 'push_settings'])
      expect(report.find((r) => r.source === `private.${name}`)).toMatchObject({ schemaOnly: true })
    expect(
      await n.system(
        'select 1 from pre_private.push_devices union all select 1 from pre_private.push_outbox',
      ),
    ).toEqual([])
    const [settings] = await n.system(
      'select open_from <= now() open, pilots, vapid_public, wake_token from pre_private.push_settings',
    )
    expect(settings).toMatchObject({ open: true, pilots: [], vapid_public: null })
    expect(tokens).not.toContain(settings!.wake_token)
    expect(await n.value('select open_from::text result from private.push_settings')).toBe(
      'infinity',
    )

    // The next minute asks the function, which finds the pair of PRE where it was.
    const before = await n.calls()
    await n.system('select pre_private.push_tick()')
    expect(await n.calls()).toBe(before + 1)
    const wake = await n.token('pre')
    expect(await n.service('pre', 'push_sender_keys($1)', [wake])).toEqual(n.keys.pre)
    await n.phone('pre', t.bruna)
    await give('pre', t)
    expect((await n.sent('pre', t.c)).map((x) => x.kind)).toEqual(['gift'])

    // The grants came with the functions.
    await n.asUser(t.bruna)
    await expect(n.db.query('select pre.push_claim($1,1)', [wake])).rejects.toThrow(denied)
    await expect(n.db.query('select pre.push_sender_keys($1)', [wake])).rejects.toThrow(denied)
    await expect(n.db.query('select * from pre_private.push_devices')).rejects.toThrow(denied)
    await n.asRole('service_role')
    await expect(n.db.query('select * from pre_private.push_devices')).rejects.toThrow(denied)
    await expect(n.db.query('select pre_private.push_pair()')).rejects.toThrow(denied)
  })
})
