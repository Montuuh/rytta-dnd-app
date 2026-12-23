import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-263: the next session of a campaign, in production and in a PRE copied before the migration.
// PGlite holds one connection: what two sessions do at once is covered here only in turns.
const migration = '20270226120000_next_session.sql'
/** Whoever was left absent comes back when the game ends. */
const comeBack = '20270301120000_absent_come_back.sql'
const db = new PGlite()
const schemas = ['public', 'pre'] as const
type Schema = (typeof schemas)[number]
type Person = {
  me: boolean
  user_id: string | null
  name: string | null
  character: { id: string; name: string; class_key: string | null; absent?: boolean } | null
  answer: 'yes' | 'no' | null
  note: string
}
type Next = {
  id: string
  revision: number
  day_revision: number
  day_set_at: string
  starts_at: string
  updated_at: string
  time_zone: string
  day: string
  time: string
  over_at: string
  place: string
  note: string
  moved_from: string | null
  answers_open: boolean
  started?: boolean
}
type State = {
  now: string
  dm: boolean
  can_answer: boolean
  next: Next | null
  people: Person[]
  last: { id: string; day: string; time: string; time_zone: string; place: string } | null
  change?: string
}
type Seen = { id: string; revision: number } | null
type Draft = {
  day: string | null
  time: string | null
  zone: string | null
  place: string | null
  note: string | null
}
const priv = (s: Schema) => (s === 'pre' ? 'pre_private' : 'private')

const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}
const asAnon = async () => {
  await db.exec('reset role; set role anon')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const scalar = async <T = string>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
const system = async (sql: string, args: unknown[] = []) => {
  await asSystem()
  return db.query<Record<string, unknown>>(sql, args)
}
const forbidden = /^Forbidden$/
const stale = /^Stale revision$/
const mismatch = /^Request mismatch$/

const emails = new Map<string, string>()
async function user(label: string) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await system('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [
    id,
    emails.get(id),
  ])
  return id
}

/** A zone where it is about midday now, so that "today" never ends in the middle of a test. */
const offset = 12 - new Date().getUTCHours()
const zone = offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`
const today = new Date(Date.now() + offset * 3_600_000).toISOString().slice(0, 10)
const plus = (count: number, from = today) =>
  new Date(Date.parse(`${from}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10)

const draft = (over: Partial<Draft> = {}): Draft => ({
  day: plus(16),
  time: '19:00',
  zone,
  place: 'Casa de Koka',
  note: '',
  ...over,
})
const get = (s: Schema, c: string | null) =>
  scalar<State>(`select ${s}.get_next_session($1) result`, [c])
const set = (s: Schema, c: string, d: Draft, seen: Seen, id: string | null = randomUUID()) =>
  scalar<State>(`select ${s}.set_next_session($1,$2,$3,$4,$5,$6,$7,$8,$9) result`, [
    c,
    d.day,
    d.time,
    d.zone,
    d.place,
    d.note,
    seen?.id ?? null,
    seen?.revision ?? null,
    id,
  ])
const remove = (s: Schema, c: string, seen: Seen, id: string | null = randomUUID()) =>
  scalar<State>(`select ${s}.remove_next_session($1,$2,$3,$4) result`, [
    c,
    seen?.id ?? null,
    seen?.revision ?? null,
    id,
  ])
const answer = (
  s: Schema,
  c: string,
  next: { id: string; day_revision: number },
  going: boolean | null,
  note: string | null = '',
  id: string | null = randomUUID(),
) =>
  scalar<State>(`select ${s}.answer_next_session($1,$2,$3,$4,$5,$6) result`, [
    c,
    next.id,
    next.day_revision,
    going,
    note,
    id,
  ])
const mine = (state: State) => state.people.find((p) => p.me)!
const answers = async (s: Schema, c: string) =>
  (
    await system(
      `select user_id, going, note, day_revision from ${priv(s)}.next_session_answers
        where campaign_id = $1 order by answered_at, user_id`,
      [c],
    )
  ).rows
/** Moves what is stored, as if time had passed. */
const store = (s: Schema, c: string, assignment: string) =>
  system(`update ${priv(s)}.next_sessions set ${assignment} where campaign_id = $1`, [c])

async function join(s: Schema, c: string, dm: string, who: string) {
  await asUser(dm)
  const invitation = await scalar(`select ${s}.invite_campaign_member($1,$2) result`, [
    c,
    emails.get(who),
  ])
  await asUser(who)
  await db.query(`select ${s}.respond_campaign_invitation($1,true)`, [invitation])
}
const role = async (s: Schema, c: string, by: string, who: string, next: string | null) => {
  await asUser(by)
  await db.query(`select ${s}.change_campaign_member($1,$2,$3)`, [c, who, next])
}
const own = async (s: Schema, c: string, who: string, name: string) => {
  await asUser(who)
  const made = await scalar<unknown>(`select ${s}.create_own_character($1,$2,$3) result`, [
    c,
    name,
    randomUUID(),
  ])
  return typeof made === 'string' ? made : (made as { id: string }).id
}
const absent = async (s: Schema, c: string, dm: string, character: string) => {
  await asUser(dm)
  await db.query(`select ${s}.set_character_absent($1,$2,true)`, [c, character])
}

/** A campaign with a DM and two Players (one with a character), another DM's campaign and an outsider. */
async function table(s: Schema) {
  const [dm, bruna, sael, outsider, otherDm] = [
    await user('koka'),
    await user('bruna'),
    await user('sael'),
    await user('outsider'),
    await user('otherdm'),
  ]
  await asUser(dm)
  const c = await scalar(`select ${s}.create_campaign('La Puerta de Sal') result`)
  await asUser(otherDm)
  const other = await scalar(`select ${s}.create_campaign('Elsewhere') result`)
  await join(s, c, dm, bruna)
  await join(s, c, dm, sael)
  const character = await own(s, c, bruna, 'Bruna')
  return { c, other, dm, bruna, sael, outsider, otherDm, character }
}
/** The same with a date, and both Players' answers when asked. */
async function dated(s: Schema, over: Partial<Draft> = {}, answered = false) {
  const t = await table(s)
  await asUser(t.dm)
  let next = (await set(s, t.c, draft(over), null)).next!
  if (answered) {
    await asUser(t.bruna)
    await answer(s, t.c, next, true, 'Llego a las 20:00')
    await asUser(t.sael)
    next = (await answer(s, t.c, next, false)).next!
  }
  return { ...t, next }
}
const openLive = async (s: Schema, c: string, dm: string) => {
  await asUser(dm)
  return (
    await scalar<{ session: { id: string } }>(`select ${s}.open_chronicle_session($1,$2) result`, [
      c,
      randomUUID(),
    ])
  ).session.id
}
const noteLive = async (s: Schema, c: string, who: string) => {
  await asUser(who)
  return (
    await scalar<{ session: { id: string } }>(
      `select ${s}.add_chronicle_live_note($1,$2,$3) result`,
      [
        c,
        randomUUID(),
        JSON.stringify({
          kind: 'text',
          body: 'Llegan al puerto',
          dm_only: false,
          noted_at: new Date().toISOString(),
        }),
      ],
    )
  ).session.id
}
const closeLive = async (s: Schema, c: string, dm: string, session: string) => {
  await asUser(dm)
  await db.query(`select ${s}.close_chronicle_session($1,$2,$3,$4)`, [
    c,
    session,
    randomUUID(),
    JSON.stringify({ episode: 1, title: '', skip: [] }),
  ])
}
/** What a refusal says, with the parts the server's log would keep. */
const refusal = async (call: Promise<unknown>) => {
  const error = (await call.then(
    () => null,
    (e: unknown) => e,
  )) as { message: string; detail?: string; where?: string } | null
  if (!error) throw new Error('was not refused')
  return error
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
  await db.exec(relaxQuotasSql)
}, 300_000)
afterAll(() => db.close())

describe.each(schemas)('who may do what with the next session in %s', (s) => {
  it('refuses anon, an outsider, a removed member and the DM of another campaign everything', async () => {
    const { c, dm, sael, outsider, otherDm, next } = await dated(s, {}, true)
    await role(s, c, dm, sael, null)
    const calls = (campaign: string) => [
      () => get(s, campaign),
      () => set(s, campaign, draft(), next),
      () => remove(s, campaign, next),
      () => answer(s, campaign, next, true),
    ]
    await asAnon()
    for (const call of calls(c)) await expect(call()).rejects.toThrow(/permission denied/)
    for (const actor of [outsider, sael, otherDm]) {
      await asUser(actor)
      // The same words, code and nothing more for a campaign that does not exist.
      const missing = calls(randomUUID())
      for (const [i, call] of calls(c).entries()) {
        const real = await refusal(call())
        const none = await refusal(missing[i]!())
        expect(real.message).toBe('Forbidden')
        expect([none.message, none.detail]).toEqual([real.message, real.detail])
      }
      await expect(get(s, null)).rejects.toThrow(forbidden)
      // The refusal comes before any value is looked at.
      await expect(set(s, c, draft({ zone: 'FOO+3', day: null }), null, null)).rejects.toThrow(
        forbidden,
      )
      await expect(answer(s, c, next, null, null, null)).rejects.toThrow(forbidden)
    }
    await asUser(dm)
    expect((await get(s, c)).next).toMatchObject({ id: next.id, revision: 1 })
    expect(await answers(s, c)).toHaveLength(1)
  })

  it('keeps setting and removing for the DM and answering for a Player', async () => {
    const { c, dm, bruna, next } = await dated(s)
    await asUser(bruna)
    await expect(set(s, c, draft({ day: plus(3) }), next)).rejects.toThrow(forbidden)
    await expect(remove(s, c, next)).rejects.toThrow(forbidden)
    await asUser(dm)
    await expect(answer(s, c, next, true)).rejects.toThrow(forbidden)
    expect((await get(s, c)).can_answer).toBe(false)
    expect(await answers(s, c)).toEqual([])
  })

  it('answers only for oneself, and only in the campaign of the date', async () => {
    const { c, other, bruna, sael, otherDm, next } = await dated(s, {}, true)
    await join(s, other, otherDm, bruna)
    await asUser(otherDm)
    const theirs = (await set(s, other, draft(), null)).next!
    await expect(set(s, other, draft({ day: plus(2) }), next)).rejects.toThrow(stale)
    await expect(remove(s, other, next)).rejects.toThrow(stale)
    await asUser(bruna)
    // A member of both cannot use the date of one with the other.
    await expect(answer(s, c, theirs, false)).rejects.toThrow(stale)
    await expect(answer(s, other, next, false)).rejects.toThrow(stale)
    await answer(s, c, next, false, 'Al final no')
    expect(await answers(s, c)).toEqual([
      { user_id: bruna, going: false, note: 'Al final no', day_revision: 1 },
      { user_id: sael, going: false, note: '', day_revision: 1 },
    ])
    expect(await answers(s, other)).toEqual([])
  })

  it('gives a super admin nothing outside, and a DM without an answer inside', async () => {
    const { c, other, next } = await dated(s)
    const admin = await user('admin')
    await system(`insert into ${priv(s)}.super_admins (user_id) values ($1)`, [admin])
    await asUser(admin)
    await expect(get(s, c)).rejects.toThrow(forbidden)
    await expect(set(s, c, draft(), next)).rejects.toThrow(forbidden)
    await expect(remove(s, c, next)).rejects.toThrow(forbidden)
    await expect(answer(s, c, next, true)).rejects.toThrow(forbidden)
    await db.query(`select ${s}.admin_enter_campaign($1)`, [c])
    const inside = await get(s, c)
    expect(inside).toMatchObject({ dm: true, can_answer: false })
    expect(inside.people).toHaveLength(2)
    expect(inside.people.some((p) => p.me)).toBe(false)
    await expect(answer(s, c, next, true)).rejects.toThrow(forbidden)
    const edited = await set(s, c, draft({ place: 'El local' }), next)
    expect(edited.change).toBe('edited')
    expect((await remove(s, c, edited.next)).next).toBeNull()
    await expect(get(s, other)).rejects.toThrow(forbidden)
    // No id at all is refused too, also while an access is open.
    await expect(get(s, null)).rejects.toThrow(forbidden)
  })

  it('lets an OAuth token read as its member and write nothing', async () => {
    const { c, dm, bruna, next } = await dated(s)
    const claims = (value: string) =>
      db.query("select set_config('request.jwt.claims', $1, false)", [value])
    try {
      for (const token of [JSON.stringify({ client_id: randomUUID() }), 'not json']) {
        await asUser(dm)
        await claims(token)
        expect((await get(s, c)).next!.id).toBe(next.id)
        await expect(set(s, c, draft({ day: plus(2) }), next)).rejects.toThrow(forbidden)
        await expect(remove(s, c, next)).rejects.toThrow(forbidden)
        await asUser(bruna)
        const read = await get(s, c)
        expect(read.dm).toBe(false)
        expect(read.people.filter((p) => p.user_id)).toHaveLength(1)
        await expect(answer(s, c, next, true)).rejects.toThrow(forbidden)
      }
    } finally {
      await claims('')
    }
    expect(await answers(s, c)).toEqual([])
  })

  it('gives no role a way into the tables', async () => {
    const { c, dm, bruna, next } = await dated(s, {}, true)
    const tables = [`${priv(s)}.next_sessions`, `${priv(s)}.next_session_answers`]
    for (const actor of [dm, bruna, null]) {
      if (actor) await asUser(actor)
      else await asAnon()
      for (const name of tables) {
        await expect(db.query(`select * from ${name}`)).rejects.toThrow(/permission denied/)
        await expect(db.query(`delete from ${name}`)).rejects.toThrow(/permission denied/)
        await expect(db.query(`update ${name} set note = 'x'`)).rejects.toThrow(/permission denied/)
      }
      await expect(
        db.query(
          `insert into ${tables[1]}(session_id, campaign_id, day_revision, user_id, going)
             values ($1,$2,1,$3,true)`,
          [next.id, c, bruna],
        ),
      ).rejects.toThrow(/permission denied/)
    }
    const granted = await system(
      `select r.rolname, t.name, p.privilege from pg_roles r, unnest($1::text[]) t(name),
          unnest(array['select','insert','update','delete','truncate','references','trigger']) p(privilege)
        where r.rolname in ('anon', 'authenticated', 'service_role')
          and has_table_privilege(r.rolname, t.name, p.privilege)`,
      [tables],
    )
    expect(granted.rows).toEqual([])
    const secured = await system(
      `select relrowsecurity from pg_class where oid = any($1::regclass[])`,
      [tables],
    )
    expect(secured.rows).toEqual([{ relrowsecurity: true }, { relrowsecurity: true }])
  })
})

describe.each(schemas)('what each person reads in %s', (s) => {
  it('a Player gets neither the ids of others nor what is only for the DM', async () => {
    const { c, dm, bruna, sael, character, next } = await dated(s, {}, true)
    await absent(s, c, dm, character)
    await asUser(sael)
    const read = await get(s, c)
    expect(read).toMatchObject({ dm: false, can_answer: true, last: null })
    expect(Object.keys(read.next!)).not.toContain('started')
    expect(read.people.map((p) => p.user_id)).toEqual([null, sael])
    expect(read.people[0]).toEqual({
      me: false,
      user_id: null,
      name: null,
      character: { id: character, name: 'Bruna', class_key: null },
      answer: 'yes',
      note: 'Llego a las 20:00',
    })
    const raw = JSON.stringify(read)
    for (const hidden of [bruna, dm, 'absent', 'started', '@example.com'])
      expect(raw).not.toContain(hidden)

    // Nor once it has started: that answers are closed, and the same end as before the start.
    await store(s, c, "starts_at = now() + interval '1 hour', started_at = now()")
    await asUser(sael)
    const during = await get(s, c)
    expect(during.can_answer).toBe(false)
    expect(during.next).toMatchObject({
      answers_open: false,
      revision: next.revision,
      updated_at: next.updated_at,
    })
    await store(s, c, 'started_at = null')
    await asUser(sael)
    expect((await get(s, c)).next!.over_at).toBe(during.next!.over_at)
    await store(s, c, 'started_at = now()')
    await asUser(dm)
    const known = await get(s, c)
    expect(Date.parse(known.next!.over_at) - Date.parse(known.now)).toBeGreaterThan(86_000_000)
    expect(JSON.stringify(during)).not.toContain('started')

    // Nor when it is over: the place of the last one stays with the DM.
    await store(s, c, 'ended_at = now()')
    await asUser(sael)
    const after = await get(s, c)
    expect(after).toMatchObject({ next: null, people: [], last: null, can_answer: false })
    expect(JSON.stringify(after)).not.toContain('Koka')
  })

  it('the DM gets every id, who is absent, whether it started and the last date', async () => {
    const { c, dm, bruna, sael, character } = await dated(s, {}, true)
    await absent(s, c, dm, character)
    const read = await get(s, c)
    expect(read).toMatchObject({ dm: true, can_answer: false, last: null })
    expect(read.next).toMatchObject({ started: false, answers_open: true })
    expect(read.people.map((p) => [p.user_id, p.me, p.answer])).toEqual([
      [bruna, false, 'yes'],
      [sael, false, 'no'],
    ])
    expect(read.people[0]!.character).toMatchObject({ absent: true })
    await store(s, c, 'ended_at = now()')
    await asUser(dm)
    expect(await get(s, c)).toMatchObject({
      next: null,
      people: [],
      last: {
        id: expect.any(String),
        day: plus(16),
        time: '19:00',
        time_zone: zone,
        place: 'Casa de Koka',
      },
    })
  })

  it('shows the active character, else an absent one, never an archived one, else the username', async () => {
    const { c, dm, bruna, sael, character } = await dated(s)
    const shown = async (who: string) => {
      await asUser(dm)
      const person = (await get(s, c)).people.find((p) => p.user_id === who)!
      await asSystem()
      const name = await scalar<string | null>(
        `select ${priv(s)}.next_session_name($1,$2) result`,
        [c, who],
      )
      // The notices of the phone read the same name as the card.
      expect(name).toBe(person.character?.name ?? person.name)
      return person
    }
    expect((await shown(bruna)).character).toMatchObject({ id: character, absent: false })
    expect(await shown(sael)).toMatchObject({ character: null, name: null })
    await asUser(sael)
    await db.query(`select ${s}.set_my_username($1)`, [`sael_${sael.slice(0, 6)}`])
    expect(await shown(sael)).toMatchObject({ character: null, name: `sael_${sael.slice(0, 6)}` })
    // The username of somebody with a character is sent to nobody, the DM and oneself included.
    await asUser(bruna)
    await db.query(`select ${s}.set_my_username($1)`, [`bruna_${bruna.slice(0, 6)}`])
    for (const reader of [bruna, sael, dm]) {
      await asUser(reader)
      const read = await get(s, c)
      expect(read.people[0]).toMatchObject({ name: null, character: { name: 'Bruna' } })
      expect(JSON.stringify(read)).not.toContain(`bruna_${bruna.slice(0, 6)}`)
    }

    // Somebody kept in reserve is not shown; one left absent is.
    const second = await own(s, c, bruna, 'Tomás')
    expect((await shown(bruna)).character).toMatchObject({ id: character, absent: false })
    await absent(s, c, dm, character)
    expect((await shown(bruna)).character).toMatchObject({ id: character, absent: true })
    // Two absent: the one that came first, always the same.
    await system(`update ${s}.characters set is_active = false, absent = true where id = $1`, [
      second,
    ])
    expect((await shown(bruna)).character).toMatchObject({ id: character, absent: true })
    // One in play wins over one left absent.
    await system(`update ${s}.characters set is_active = true, absent = false where id = $1`, [
      second,
    ])
    expect((await shown(bruna)).character).toMatchObject({ id: second, absent: false })
    // An absent character cannot be archived: it comes back first.
    await system(`update ${s}.characters set absent = false where id = $1`, [character])
    await system(
      `update ${s}.characters set is_active = false, archived_at = now()
        where campaign_id = $1 and user_id = $2`,
      [c, bruna],
    )
    expect((await shown(bruna)).character).toBeNull()
  })

  it('lists the Players in the order they came, the same persons the notices expect', async () => {
    const { c, dm, bruna, sael, next } = await dated(s)
    const ilse = await user('ilse')
    await join(s, c, dm, ilse)
    await asUser(ilse)
    const read = await get(s, c)
    expect(read.people).toHaveLength(3)
    expect(mine(read)).toMatchObject({ user_id: ilse, answer: null })
    expect(read.can_answer).toBe(true)
    await answer(s, c, next, true)
    await asUser(dm)
    expect((await get(s, c)).people.map((p) => p.user_id)).toEqual([bruna, sael, ilse])
    const expected = await system(
      `select e.id from ${priv(s)}.next_session_expected($1) e(id) order by e.id`,
      [next.id],
    )
    expect(expected.rows.map((r) => r.id)).toEqual([bruna, sael, ilse].sort())
  })

  it('without a date there is nobody and nothing', async () => {
    const { c, dm, bruna } = await table(s)
    for (const [actor, isDm] of [
      [dm, true],
      [bruna, false],
    ] as const) {
      await asUser(actor)
      expect(await get(s, c)).toEqual({
        now: expect.any(String),
        dm: isDm,
        can_answer: false,
        next: null,
        people: [],
        last: null,
      })
    }
  })
})

describe.each(schemas)('setting, correcting and moving the date in %s', (s) => {
  it('stores what was written and says it back', async () => {
    const { c, dm } = await table(s)
    await asUser(dm)
    const made = await set(s, c, draft({ place: '  Casa de Koka ', note: ' Traed dados ' }), null)
    expect(made).toMatchObject({ change: 'new', last: null })
    expect(made.next).toEqual({
      id: expect.any(String),
      revision: 1,
      day_revision: 1,
      day_set_at: expect.any(String),
      starts_at: expect.any(String),
      updated_at: expect.any(String),
      time_zone: zone,
      day: plus(16),
      time: '19:00',
      over_at: expect.any(String),
      place: 'Casa de Koka',
      note: 'Traed dados',
      moved_from: null,
      answers_open: true,
      started: false,
    })
  })

  it('keeps the answers when the hour, the place, the note or the zone change on the same day', async () => {
    const { c, dm, next } = await dated(s, {}, true)
    await store(s, c, "day_set_at = '2026-01-01T00:00:00Z'")
    await asUser(dm)
    let seen: Next = next
    const wider = { place: 'El local', note: 'Traed dados', time: '18:30' }
    for (const over of [
      { place: 'El local' },
      { place: 'El local', note: 'Traed dados' },
      wider,
      // Greenwich has the same day at half past six, wherever this test runs.
      { ...wider, time: '12:00', zone: 'Etc/GMT' },
    ]) {
      const saved = await set(s, c, draft(over), seen)
      expect(saved.change).toBe('edited')
      expect(saved.next).toMatchObject({
        id: next.id,
        day_revision: 1,
        revision: seen.revision + 1,
        moved_from: null,
        day: plus(16),
      })
      // Only another day sets it: the reminders count from here.
      expect(Date.parse(saved.next!.day_set_at)).toBe(Date.parse('2026-01-01T00:00:00Z'))
      seen = saved.next!
    }
    expect(await answers(s, c)).toHaveLength(2)
  })

  it('erases the answers when it moves to another day, in the same operation', async () => {
    const { c, dm, bruna, next } = await dated(s, {}, true)
    await store(s, c, "day_set_at = '2026-01-01T00:00:00Z'")
    await asUser(dm)
    const moved = await set(s, c, draft({ day: plus(18) }), next)
    expect(moved.change).toBe('moved')
    expect(moved.next).toMatchObject({
      id: next.id,
      revision: 2,
      day_revision: 2,
      day: plus(18),
      moved_from: plus(16),
    })
    expect(Date.parse(moved.next!.day_set_at)).toBeGreaterThan(Date.parse('2026-01-02'))
    expect(moved.people.map((p) => [p.answer, p.note])).toEqual([
      [null, ''],
      [null, ''],
    ])
    expect(await answers(s, c)).toEqual([])
    // Twice shows the last day before; an edit after it keeps the news.
    await asUser(dm)
    const again = (await set(s, c, draft({ day: plus(20) }), moved.next)).next!
    expect(again).toMatchObject({ day_revision: 3, moved_from: plus(18) })
    const edited = (await set(s, c, draft({ day: plus(20), time: '20:00' }), again)).next!
    expect(edited).toMatchObject({ day_revision: 3, revision: 4, moved_from: plus(18) })
    await asUser(bruna)
    expect((await get(s, c)).next!.moved_from).toBe(plus(18))
  })

  it('counts a change of zone that moves the day as a move', async () => {
    const { c, dm, next } = await dated(s, { zone: 'Pacific/Auckland', time: '09:00' }, true)
    await asUser(dm)
    // The same instant, read in Honolulu, is the day before.
    const instant = await scalar<{ day: string; time: string }>(
      `select jsonb_build_object('day', (t at time zone 'Pacific/Honolulu')::date,
          'time', to_char(t at time zone 'Pacific/Honolulu', 'HH24:MI')) result
         from (select $1::timestamptz t) x`,
      [next.starts_at],
    )
    expect(instant.day).toBe(plus(15))
    const moved = await set(s, c, draft({ ...instant, zone: 'Pacific/Honolulu' }), next)
    expect(moved.change).toBe('moved')
    expect(Date.parse(moved.next!.starts_at)).toBe(Date.parse(next.starts_at))
    expect(moved.next).toMatchObject({ day: plus(15), moved_from: plus(16) })
    expect(await answers(s, c)).toEqual([])
  })

  it('writes nothing when nothing differs', async () => {
    const { c, dm, next } = await dated(s, {}, true)
    const row = async () =>
      (
        await system(
          `select n.*, n.xmin::text from ${priv(s)}.next_sessions n where campaign_id=$1`,
          [c],
        )
      ).rows
    const before = await row()
    await asUser(dm)
    const same = await set(s, c, draft({ place: ' Casa de Koka' }), next)
    expect(same.change).toBe('same')
    expect(same.next).toMatchObject({ revision: 1, updated_at: next.updated_at })
    expect(await row()).toEqual(before)
    expect(await answers(s, c)).toHaveLength(2)
  })

  it('takes another day for another session once the hour has passed or the game has begun', async () => {
    for (const passed of ["starts_at = now() - interval '1 hour'", 'started_at = now()']) {
      const { c, dm, next } = await dated(s, { day: today, time: '23:00' }, true)
      await store(s, c, passed)
      await asUser(dm)
      const later = await set(s, c, draft({ day: plus(7) }), next)
      expect(later.change).toBe('new')
      expect(later.next).toMatchObject({
        revision: 1,
        day_revision: 1,
        moved_from: null,
        started: false,
        answers_open: true,
      })
      expect(later.next!.id).not.toBe(next.id)
      expect(await answers(s, c)).toEqual([])
    }
  })

  it('corrects tonight during the game without asking the table again', async () => {
    const { c, dm, next } = await dated(s, { day: today, time: '23:00' }, true)
    await store(s, c, 'started_at = now()')
    await asUser(dm)
    const edited = await set(s, c, draft({ day: today, time: '23:00', place: 'El local' }), next)
    expect(edited.change).toBe('edited')
    expect(edited.next).toMatchObject({ id: next.id, started: true, place: 'El local' })
    expect(await answers(s, c)).toHaveLength(2)
  })

  it('refuses a day, an hour, a zone or a text that cannot be, and keeps the text out of the error', async () => {
    const { c, dm } = await table(s)
    await asUser(dm)
    for (const day of [plus(-1), plus(367), null, 'infinity', '-infinity'])
      await expect(set(s, c, draft({ day }), null), String(day)).rejects.toThrow(/^Invalid date$/)
    for (const time of ['24:00', '19:00:30', null])
      await expect(set(s, c, draft({ time }), null), String(time)).rejects.toThrow(
        /^Invalid request$/,
      )
    for (const bad of ['FOO+3', 'europe/madrid', '+02', '', 'x'.repeat(200), null])
      await expect(set(s, c, draft({ zone: bad }), null), String(bad)).rejects.toThrow(
        /^Invalid time zone$/,
      )
    for (const over of [
      { place: `Calle ${'a'.repeat(80)}` },
      { note: `Portal ${'a'.repeat(300)}` },
    ]) {
      const error = await refusal(set(s, c, draft(over), null))
      expect(error.message).toBe('Invalid request')
      expect(JSON.stringify([error.detail, error.where])).not.toMatch(/Calle|Portal/)
    }
    await expect(set(s, c, draft(), null, null)).rejects.toThrow(/^Invalid request$/)
    expect((await get(s, c)).next).toBeNull()
    // The edges are allowed, and an empty place too.
    const edge = await set(s, c, draft({ day: plus(366), place: null, note: null }), null)
    expect(edge.next).toMatchObject({ day: plus(366), place: '', note: '' })
    expect((await set(s, c, draft({ day: today, time: '00:00' }), edge.next)).next!.day).toBe(today)
  })

  it('removes the date with its answers, and one already gone is no error', async () => {
    const { c, dm, bruna, next } = await dated(s, {}, true)
    await asUser(dm)
    await expect(remove(s, c, { ...next, revision: 9 })).rejects.toThrow(stale)
    await expect(remove(s, c, null)).rejects.toThrow(stale)
    await expect(remove(s, c, next, null)).rejects.toThrow(/^Invalid request$/)
    const id = randomUUID()
    expect(await remove(s, c, next, id)).toMatchObject({ next: null, people: [], last: null })
    expect(await answers(s, c)).toEqual([])
    await asUser(dm)
    expect((await remove(s, c, next)).next).toBeNull()
    // A late repeat of the removal does not take the date set since.
    const fresh = await set(s, c, draft(), null)
    expect((await remove(s, c, next, id)).next!.id).toBe(fresh.next!.id)
    await asUser(bruna)
    await expect(answer(s, c, next, true)).rejects.toThrow(stale)
    // One that is over stays as the last date until the DM removes that one, by the id it is read with.
    await store(s, c, 'ended_at = now()')
    await asUser(dm)
    for (const seen of [null, next])
      expect((await remove(s, c, seen)).last).toMatchObject({ id: fresh.next!.id })
    const { last } = await get(s, c)
    expect((await remove(s, c, { id: last!.id, revision: 0 })).last).toBeNull()
    expect(
      (await system(`select 1 from ${priv(s)}.next_sessions where campaign_id = $1`, [c])).rows,
    ).toEqual([])
  })
})

describe.each(schemas)('answers in %s', (s) => {
  it('can change until it starts, and the same one writes nothing', async () => {
    const { c, bruna, next } = await dated(s)
    await asUser(bruna)
    expect(mine(await answer(s, c, next, true, '  Llego a las 20:00 '))).toMatchObject({
      answer: 'yes',
      note: 'Llego a las 20:00',
    })
    const row = async () =>
      (
        await system(
          `select a.*, a.xmin::text from ${priv(s)}.next_session_answers a where a.campaign_id=$1`,
          [c],
        )
      ).rows
    const before = await row()
    await asUser(bruna)
    await answer(s, c, next, true, 'Llego a las 20:00')
    expect(await row()).toEqual(before)
    await asUser(bruna)
    expect(mine(await answer(s, c, next, false))).toMatchObject({ answer: 'no', note: '' })
    const error = await refusal(answer(s, c, next, true, `Calle ${'a'.repeat(80)}`))
    expect(error.message).toBe('Invalid request')
    expect(JSON.stringify([error.detail, error.where])).not.toContain('Calle')
    await expect(answer(s, c, next, null)).rejects.toThrow(/^Invalid request$/)
    await expect(answer(s, c, next, true, '', null)).rejects.toThrow(/^Invalid request$/)
    await store(s, c, 'started_at = now()')
    await asUser(bruna)
    await expect(answer(s, c, next, true)).rejects.toThrow(/^Answers closed$/)
    await store(s, c, 'ended_at = now()')
    await asUser(bruna)
    await expect(answer(s, c, next, true)).rejects.toThrow(stale)
    expect((await answers(s, c))[0]).toMatchObject({ going: false })
  })

  it('never counts one given to a former day, also when it comes back to that day', async () => {
    const { c, dm, bruna, next } = await dated(s, { day: plus(7) }, true)
    await asUser(dm)
    const away = (await set(s, c, draft({ day: plus(9) }), next)).next!
    await asUser(bruna)
    await expect(answer(s, c, next, true)).rejects.toThrow(stale)
    await asUser(dm)
    const back = (await set(s, c, draft({ day: plus(7) }), away)).next!
    expect(back).toMatchObject({ day: next.day, starts_at: next.starts_at, day_revision: 3 })
    await asUser(bruna)
    await expect(answer(s, c, next, true)).rejects.toThrow(stale)
    await expect(answer(s, c, away, true)).rejects.toThrow(stale)
    expect(await answers(s, c)).toEqual([])
    await asUser(bruna)
    expect(mine(await answer(s, c, back, true)).answer).toBe('yes')
  })

  it('cannot be stored for a former day even by the owner of the database', async () => {
    const { c, bruna, sael, next } = await dated(s)
    await asUser(bruna)
    await answer(s, c, next, true)
    const insert = (day: number, campaign = c, who = sael) =>
      system(
        `insert into ${priv(s)}.next_session_answers(session_id, campaign_id, day_revision, user_id, going)
           values ($1,$2,$3,$4,true)`,
        [next.id, campaign, day, who],
      )
    // The day cannot rise while an answer points at it.
    await expect(store(s, c, 'day_revision = day_revision + 1')).rejects.toThrow(/foreign key/)
    await system(`delete from ${priv(s)}.next_session_answers where campaign_id = $1`, [c])
    await store(s, c, 'day_revision = day_revision + 1')
    await expect(insert(1)).rejects.toThrow(/foreign key/)
    const elsewhere = await table(s)
    await expect(insert(2, elsewhere.c)).rejects.toThrow(/foreign key/)
    await expect(insert(2, c, elsewhere.bruna)).rejects.toThrow(/foreign key/)
    await insert(2)
  })

  it('go with whoever leaves, and coming back means answering again', async () => {
    const { c, dm, bruna, sael, next } = await dated(s, {}, true)
    await role(s, c, dm, bruna, null)
    await asUser(dm)
    expect((await get(s, c)).people.map((p) => p.user_id)).toEqual([sael])
    expect(await answers(s, c)).toHaveLength(1)
    await asUser(bruna)
    await expect(get(s, c)).rejects.toThrow(forbidden)
    await join(s, c, dm, bruna)
    await asUser(bruna)
    expect(mine(await get(s, c))).toMatchObject({ answer: null, note: '' })
    await answer(s, c, next, true)
    expect(await answers(s, c)).toHaveLength(2)
    // A Player made DM leaves the list; made Player again, answers again.
    await role(s, c, dm, bruna, 'dm')
    await asUser(bruna)
    expect((await get(s, c)).people.map((p) => p.user_id)).toEqual([sael])
    await expect(answer(s, c, next, true)).rejects.toThrow(forbidden)
    expect(await answers(s, c)).toHaveLength(1)
    await role(s, c, dm, bruna, 'player')
    await asUser(bruna)
    expect(mine(await get(s, c)).answer).toBeNull()
    // A role set to what it was takes nothing away.
    await role(s, c, dm, sael, 'player')
    expect(await answers(s, c)).toHaveLength(1)
  })

  it('who joins after a move is not told of a day they never saw', async () => {
    const { c, dm, bruna, next } = await dated(s)
    await asUser(dm)
    await set(s, c, draft({ day: plus(18) }), next)
    const ilse = await user('ilse')
    await join(s, c, dm, ilse)
    await asUser(ilse)
    const read = await get(s, c)
    expect(read.next!.moved_from).toBeNull()
    expect(read.can_answer).toBe(true)
    await asUser(bruna)
    expect((await get(s, c)).next!.moved_from).toBe(plus(16))
  })
})

describe.each(schemas)('repeated and late requests in %s', (s) => {
  it('answers a repeat with the state of today and the first change', async () => {
    const { c, dm, bruna } = await table(s)
    await asUser(dm)
    const id = randomUUID()
    const first = await set(s, c, draft(), null, id)
    const moved = await set(s, c, draft({ day: plus(18) }), first.next)
    const again = await set(s, c, draft(), null, id)
    expect(again.change).toBe('new')
    expect(again.next).toMatchObject({ id: first.next!.id, day: plus(18), revision: 2 })
    await asUser(bruna)
    const mineId = randomUUID()
    await answer(s, c, moved.next!, true, 'Llego tarde', mineId)
    await answer(s, c, moved.next!, false)
    expect(mine(await answer(s, c, moved.next!, true, 'Llego tarde', mineId)).answer).toBe('no')
  })

  it('refuses the id of another request, actor or function', async () => {
    const { c, dm, bruna, sael, other, otherDm } = await table(s)
    await asUser(dm)
    const id = randomUUID()
    const { next } = await set(s, c, draft({ place: 'Casa de Koka' }), null, id)
    for (const over of [{ place: 'El local' }, { note: 'x' }, { day: plus(3) }, { time: '20:00' }])
      await expect(set(s, c, draft(over), null, id)).rejects.toThrow(mismatch)
    await expect(set(s, c, draft(), next, id)).rejects.toThrow(mismatch)
    await expect(remove(s, c, next, id)).rejects.toThrow(mismatch)
    const level = randomUUID()
    await db.query(`select ${s}.set_party_level($1,3,$2)`, [c, level])
    await expect(remove(s, c, next, level)).rejects.toThrow(mismatch)
    await asUser(otherDm)
    await expect(set(s, other, draft(), null, id)).rejects.toThrow(mismatch)
    await asUser(bruna)
    await expect(answer(s, c, next!, true, '', id)).rejects.toThrow(mismatch)
    const mineId = randomUUID()
    await answer(s, c, next!, true, 'Tarde', mineId)
    await expect(answer(s, c, next!, true, 'Pronto', mineId)).rejects.toThrow(mismatch)
    await expect(answer(s, c, next!, false, 'Tarde', mineId)).rejects.toThrow(mismatch)
    await asUser(sael)
    await expect(answer(s, c, next!, true, 'Tarde', mineId)).rejects.toThrow(mismatch)
    expect(await answers(s, c)).toHaveLength(1)
  })

  it('refuses a repeat from whoever may no longer make it', async () => {
    const { c, dm, bruna, sael } = await table(s)
    await role(s, c, dm, sael, 'dm')
    await asUser(sael)
    const id = randomUUID()
    const { next } = await set(s, c, draft(), null, id)
    await asUser(bruna)
    const mineId = randomUUID()
    await answer(s, c, next!, true, '', mineId)
    await role(s, c, dm, sael, 'player')
    await role(s, c, dm, bruna, null)
    await asUser(sael)
    await expect(set(s, c, draft(), null, id)).rejects.toThrow(forbidden)
    await asUser(bruna)
    await expect(answer(s, c, next!, true, '', mineId)).rejects.toThrow(forbidden)
  })

  it('leaves no place and no note in the request rows, the audit or the news', async () => {
    const { c, dm, bruna, next } = await dated(s, {
      place: 'Calle del Pozo 7',
      note: 'Portal azul',
    })
    await asUser(bruna)
    await answer(s, c, next, true, 'Con mi hermana')
    await asUser(dm)
    const moved = await set(s, c, draft({ day: plus(3), place: 'Calle del Pozo 7' }), next)
    await remove(s, c, moved.next)
    await asSystem()
    const tables = await db.query<{ name: string }>(
      `select format('%I.%I', n.nspname, r.relname) as name from pg_class r
         join pg_namespace n on n.oid = r.relnamespace
        where r.relkind = 'r' and n.nspname in ($1, $2)`,
      [s, priv(s)],
    )
    for (const { name } of tables.rows)
      expect(
        await scalar<number>(
          `select count(*)::int result from ${name} t where t::text ~ 'Calle del Pozo|Portal azul|Con mi hermana'`,
        ),
        name,
      ).toBe(0)
    const requests = await system(
      `select result, payload from ${priv(s)}.campaign_requests where campaign_id = $1 order by created_at`,
      [c],
    )
    expect(requests.rows.map((r) => Object.keys(r.result as object).sort())).toEqual([
      ['change', 'id'],
      ['id'],
      ['change', 'id'],
      ['id'],
    ])
    // Nor whether somebody comes: the answer is inside the digest.
    expect(requests.rows[1]!.payload).toEqual([
      'next_session_answer',
      c,
      next.id,
      1,
      expect.stringMatching(/^[0-9a-f]{64}$/),
    ])
  })

  it('takes twenty answers a minute from one person in one campaign', async () => {
    const { c, other, bruna, sael, otherDm, next } = await dated(s)
    await join(s, other, otherDm, bruna)
    await asUser(otherDm)
    const theirs = (await set(s, other, draft(), null)).next!
    await asUser(bruna)
    const last = randomUUID()
    // The same answer under a new id counts too, and keeps its row.
    for (let i = 0; i < 19; i++) await answer(s, c, next, true)
    await answer(s, c, next, false, '', last)
    await expect(answer(s, c, next, true)).rejects.toThrow(/^Too many requests$/)
    // A repeat is not a new request; another campaign and another person count apart.
    expect(mine(await answer(s, c, next, false, '', last)).answer).toBe('no')
    await answer(s, other, theirs, true)
    await asUser(sael)
    await answer(s, c, next, true)
    await system(
      `update ${priv(s)}.campaign_requests set created_at = created_at - interval '1 minute'
        where campaign_id = $1`,
      [c],
    )
    await asUser(bruna)
    expect(mine(await answer(s, c, next, true)).answer).toBe('yes')
  })

  it('a late repeat of the same answer does not undo a change of mind', async () => {
    const { c, bruna, next } = await dated(s)
    await asUser(bruna)
    const again = randomUUID()
    await answer(s, c, next, true)
    await answer(s, c, next, true, '', again)
    await answer(s, c, next, false)
    expect(mine(await answer(s, c, next, true, '', again)).answer).toBe('no')
  })

  it('never locks a campaign for whoever has no say in it, nor for a zone that is not one', async () => {
    const { c, dm, bruna, outsider, otherDm, next } = await dated(s)
    const lock = async () => {
      await asSystem()
      return scalar(`select xmax::text result from ${s}.campaigns where id = $1`, [c])
    }
    const before = await lock()
    for (const actor of [outsider, otherDm, bruna]) {
      await asUser(actor)
      await expect(set(s, c, draft(), next)).rejects.toThrow(forbidden)
      await expect(remove(s, c, next)).rejects.toThrow(forbidden)
    }
    for (const actor of [outsider, otherDm, dm]) {
      await asUser(actor)
      await expect(answer(s, c, next, true)).rejects.toThrow(forbidden)
    }
    await asUser(dm)
    await expect(set(s, c, draft({ zone: 'FOO+3' }), next)).rejects.toThrow(/^Invalid time zone$/)
    expect(await lock()).toBe(before)
    // A refusal behind the lock does leave its mark, so the check above means something.
    await asUser(dm)
    await expect(set(s, c, draft({ day: plus(-1) }), next)).rejects.toThrow(/^Invalid date$/)
    expect(await lock()).not.toBe(before)
  })

  it('checks again behind the lock', async () => {
    await asSystem()
    for (const [fn, gate] of [
      ['set_next_session', 'is_campaign_dm(target_campaign)'],
      ['remove_next_session', 'is_campaign_dm(target_campaign)'],
      ['answer_next_session', 'next_session_player(target_campaign)'],
    ] as const) {
      const [free, locked] = (
        await scalar(
          `select prosrc result from pg_proc where pronamespace = $1::regnamespace and proname = $2`,
          [s, fn],
        )
      ).split(`from ${s}.campaigns c where c.id = target_campaign for update`)
      expect(free, fn).toContain(gate)
      expect(locked, fn).toContain(gate)
    }
  })

  it('does not look up again the zone the date already has', async () => {
    const { c, dm, next } = await dated(s)
    // A zone the list does not have: only the comparison with the stored one lets it through.
    await store(s, c, "time_zone = 'FOO+3'")
    await asUser(dm)
    const saved = await set(s, c, draft({ zone: 'FOO+3', place: 'El local' }), next)
    expect(saved.next).toMatchObject({ time_zone: 'FOO+3', place: 'El local' })
    await expect(set(s, c, draft({ zone: 'FOO+4' }), saved.next)).rejects.toThrow(
      /^Invalid time zone$/,
    )
  })

  it('refuses the DM who did not see the latest date', async () => {
    const { c, dm, sael, next } = await dated(s)
    await role(s, c, dm, sael, 'dm')
    await asUser(sael)
    const theirs = (await set(s, c, draft({ day: plus(18) }), next)).next!
    await asUser(dm)
    await expect(set(s, c, draft({ day: plus(20) }), next)).rejects.toThrow(stale)
    await expect(remove(s, c, next)).rejects.toThrow(stale)
    // "I saw none" when there is one.
    await expect(set(s, c, draft({ day: plus(20) }), null)).rejects.toThrow(stale)
    await expect(
      set(s, c, draft({ day: plus(20) }), { id: theirs.id, revision: 1 }),
    ).rejects.toThrow(stale)
    expect((await get(s, c)).next).toMatchObject({ day: plus(18), revision: 2 })
    // "I saw one" after it was removed.
    await remove(s, c, theirs)
    await asUser(sael)
    await expect(set(s, c, draft(), theirs)).rejects.toThrow(stale)
    expect((await get(s, c)).next).toBeNull()
  })

  it('takes the date that is over, or none, as seen when the next one is set', async () => {
    for (const sawIt of [true, false]) {
      const { c, dm, next } = await dated(s, {}, true)
      await store(s, c, 'ended_at = now()')
      await asUser(dm)
      await expect(set(s, c, draft(), { id: randomUUID(), revision: 1 })).rejects.toThrow(stale)
      const made = await set(s, c, draft(), sawIt ? next : null)
      expect(made).toMatchObject({ change: 'new', last: null })
      expect(made.next!.id).not.toBe(next.id)
      expect(made.people.every((p) => p.answer === null)).toBe(true)
    }
  })
})

describe.each(schemas)('the date and the game in %s', (s) => {
  it('starts when a DM opens a session on its day, or anybody once the hour has come, and ends when it closes', async () => {
    for (const opens of ['button', 'dm note', 'note'] as const) {
      const { c, dm, bruna, next } = await dated(s, { day: today, time: '23:00' }, true)
      await asUser(dm)
      await db.query(`select ${s}.set_campaign_modules($1,$2)`, [c, ['party', 'chronicles']])
      if (opens === 'note') await store(s, c, "starts_at = now() - interval '1 minute'")
      const session =
        opens === 'button'
          ? await openLive(s, c, dm)
          : await noteLive(s, c, opens === 'note' ? bruna : dm)
      await asUser(dm)
      const during = await get(s, c)
      expect(during.next).toMatchObject({ started: true, answers_open: false, revision: 1 })
      expect(during.next!.updated_at).toBe(next.updated_at)
      expect(during.people.map((p) => p.answer)).toEqual(['yes', 'no'])
      await asUser(bruna)
      await expect(answer(s, c, next, false)).rejects.toThrow(/^Answers closed$/)
      await store(s, c, "starts_at = now() - interval '1 minute'")
      await closeLive(s, c, dm, session)
      await asUser(dm)
      expect(await get(s, c)).toMatchObject({ next: null, last: { day: today } })
      const made = await set(s, c, draft({ day: today, time: '23:00' }), null)
      expect(made.change).toBe('new')
      expect(made.next!.id).not.toBe(next.id)
    }
  })

  it('keeps the answers open when a Player notes something before the hour', async () => {
    const { c, dm, bruna, sael, next } = await dated(s, { day: today, time: '23:00' }, true)
    await asUser(dm)
    await db.query(`select ${s}.set_campaign_modules($1,$2)`, [c, ['party', 'chronicles']])
    const early = await noteLive(s, c, bruna)
    await asUser(sael)
    expect((await get(s, c)).next).toMatchObject({ answers_open: true })
    expect(mine(await answer(s, c, next, true)).answer).toBe('yes')
    // Closing that one before the hour leaves the date alone.
    await closeLive(s, c, dm, early)
    await asUser(dm)
    expect((await get(s, c)).next).toMatchObject({ id: next.id, started: false })
    expect(await answers(s, c)).toHaveLength(2)
    // The DM's own opening starts it.
    const night = await openLive(s, c, dm)
    expect((await get(s, c)).next).toMatchObject({ id: next.id, started: true })
    await store(s, c, "starts_at = now() - interval '1 minute'")
    await closeLive(s, c, dm, night)
    expect((await get(s, c)).next).toBeNull()
  })

  it('a session the DM opens and closes before the hour does not use up the date', async () => {
    const { c, dm, bruna, next } = await dated(s, { day: today, time: '23:00' }, true)
    await store(s, c, "starts_at = now() + interval '2 minutes'")
    const early = await openLive(s, c, dm)
    await asUser(bruna)
    await expect(answer(s, c, next, false)).rejects.toThrow(/^Answers closed$/)
    await closeLive(s, c, dm, early)
    await asUser(dm)
    expect((await get(s, c)).next).toMatchObject({
      id: next.id,
      started: false,
      answers_open: true,
    })
    expect(await answers(s, c)).toHaveLength(2)
    await asUser(bruna)
    expect(mine(await answer(s, c, next, false)).answer).toBe('no')
  })

  it('leaves a later date alone when a session opens and closes before its day', async () => {
    const { c, dm, next } = await dated(s, { day: plus(1), time: '00:00' }, true)
    const session = await openLive(s, c, dm)
    expect((await get(s, c)).next).toMatchObject({ started: false, answers_open: true })
    await closeLive(s, c, dm, session)
    expect((await get(s, c)).next).toMatchObject({ id: next.id, started: false })
    expect(await answers(s, c)).toHaveLength(2)
  })

  it('ends a date whose hour has passed even if the session was opened days before', async () => {
    const { c, dm } = await dated(s)
    const session = await openLive(s, c, dm)
    await store(s, c, "starts_at = now() - interval '2 hours'")
    await asUser(dm)
    expect((await get(s, c)).next).toMatchObject({ started: false, answers_open: true })
    await closeLive(s, c, dm, session)
    expect((await get(s, c)).next).toBeNull()
  })

  it('never gets in the way of a campaign without a date, or with a zone the server lost', async () => {
    const plain = await table(s)
    await closeLive(s, plain.c, plain.dm, await openLive(s, plain.c, plain.dm))
    const lost = await dated(s, { day: today, time: '23:00' })
    await store(s, lost.c, "time_zone = 'Atlantis/Gone'")
    await closeLive(s, lost.c, lost.dm, await openLive(s, lost.c, lost.dm))
    const open = await system(
      `select closed_at is not null closed from ${s}.chronicle_sessions where campaign_id = any($1)`,
      [[plain.c, lost.c]],
    )
    expect(open.rows).toEqual([{ closed: true }, { closed: true }])
  })

  it('a date nobody opened is over by itself, and one that started lasts a day at most', async () => {
    const { c, dm, bruna, next } = await dated(s, {}, true)
    await store(s, c, "starts_at = starts_at - interval '20 days'")
    await asUser(bruna)
    await expect(answer(s, c, next, true)).rejects.toThrow(stale)
    expect((await get(s, c)).next).toBeNull()
    await store(s, c, "started_at = now() - interval '23 hours 59 minutes'")
    await asUser(dm)
    expect((await get(s, c)).next).toMatchObject({ started: true })
    await store(s, c, "started_at = now() - interval '24 hours'")
    await asUser(dm)
    expect((await get(s, c)).next).toBeNull()
  })
})

describe.each(schemas)('who was left absent when the game ends in %s', (s) => {
  const roster = async (c: string) =>
    Object.fromEntries(
      (
        await system(
          `select name, case when absent then 'absent' when is_active then 'active' else 'reserve' end as state
             from ${s}.characters where campaign_id = $1 order by created_at`,
          [c],
        )
      ).rows.map((row) => [row.name, row.state]),
    )
  const finish = (c: string | null) => db.query(`select ${s}.finish_game($1)`, [c])
  const hourCame = (c: string) => store(s, c, "starts_at = now() - interval '1 minute'")

  it('comes back active when the DM closes the session, and the history says so', async () => {
    const { c, dm, character } = await dated(s, { day: today, time: '23:00' }, true)
    await absent(s, c, dm, character)
    const session = await openLive(s, c, dm)
    await hourCame(c)
    expect(await roster(c)).toEqual({ Bruna: 'absent' })
    await closeLive(s, c, dm, session)
    expect(await roster(c)).toEqual({ Bruna: 'active' })
    const history = await system(
      `select actor_id, after_value -> 'absent' as absent from ${s}.character_events
        where campaign_id = $1 and character_id = $2 and (before_value -> 'absent') is distinct from (after_value -> 'absent')
          and before_value is not null order by created_at`,
      [c, character],
    )
    expect(history.rows).toEqual([
      { actor_id: dm, absent: true },
      { actor_id: dm, absent: false },
    ])
  })

  it('needs no date, and one for another day changes nothing', async () => {
    for (const day of [null, plus(9)]) {
      const { c, dm, character } = await table(s)
      if (day) {
        await asUser(dm)
        await set(s, c, draft({ day }), null)
      }
      await absent(s, c, dm, character)
      await closeLive(s, c, dm, await openLive(s, c, dm))
      expect(await roster(c)).toEqual({ Bruna: 'active' })
      await asUser(dm)
      expect((await get(s, c)).next?.day ?? null).toBe(day)
    }
  })

  it('stays absent when the session closes before the hour of today: nobody has played', async () => {
    const { c, dm, character } = await dated(s, { day: today, time: '23:00' }, true)
    await store(s, c, "starts_at = now() + interval '2 minutes'")
    await absent(s, c, dm, character)
    await closeLive(s, c, dm, await openLive(s, c, dm))
    expect(await roster(c)).toEqual({ Bruna: 'absent' })
    await asUser(dm)
    await finish(c)
    expect(await roster(c)).toEqual({ Bruna: 'absent' })
  })

  it('leaves one active character for each Player, and nobody without a Player comes back', async () => {
    const { c, dm, bruna, sael, character } = await table(s)
    const second = await own(s, c, bruna, 'Bruna dos')
    const reserve = await own(s, c, sael, 'Sael')
    await own(s, c, sael, 'Sael dos')
    await asUser(dm)
    const pet = await scalar(`select ${s}.create_character($1,'Garra') result`, [c])
    for (const one of [character, second, reserve, pet]) await absent(s, c, dm, one)
    await asUser(sael)
    const other = (
      await system(`select id from ${s}.characters where campaign_id = $1 and name = 'Sael dos'`, [
        c,
      ])
    ).rows[0]!.id
    await asUser(dm)
    await db.query(`select ${s}.set_active_character($1,$2)`, [c, other])
    expect(await roster(c)).toEqual({
      Bruna: 'absent',
      'Bruna dos': 'absent',
      Sael: 'absent',
      'Sael dos': 'active',
      Garra: 'absent',
    })
    await closeLive(s, c, dm, await openLive(s, c, dm))
    expect(await roster(c)).toEqual({
      Bruna: 'active',
      'Bruna dos': 'reserve',
      Sael: 'reserve',
      'Sael dos': 'active',
      Garra: 'absent',
    })
  })

  it('comes back too when the DM finishes and leaves the session open, and the date ends', async () => {
    const { c, dm, character } = await dated(s, { day: today, time: '23:00' }, true)
    await absent(s, c, dm, character)
    const session = await openLive(s, c, dm)
    await hourCame(c)
    await asUser(dm)
    expect((await get(s, c)).next).toMatchObject({ started: true })
    for (const time of ['once', 'twice']) {
      await finish(c)
      expect(await roster(c), time).toEqual({ Bruna: 'active' })
      await asUser(dm)
      expect(await get(s, c)).toMatchObject({ next: null, last: { day: today } })
    }
    const open = await system(`select closed_at from ${s}.chronicle_sessions where id = $1`, [
      session,
    ])
    expect(open.rows).toEqual([{ closed_at: null }])
  })

  it('comes back also when the server lost the zone of the date', async () => {
    const { c, dm, character } = await dated(s, { day: today, time: '23:00' })
    await absent(s, c, dm, character)
    await store(s, c, "time_zone = 'Atlantis/Gone'")
    await closeLive(s, c, dm, await openLive(s, c, dm))
    expect(await roster(c)).toEqual({ Bruna: 'active' })
  })

  it('a session closed after its game was finished counts as another game', async () => {
    const { c, dm, character } = await table(s)
    const session = await openLive(s, c, dm)
    await asUser(dm)
    await finish(c)
    await absent(s, c, dm, character)
    await closeLive(s, c, dm, session)
    expect(await roster(c)).toEqual({ Bruna: 'active' })
  })

  it('leaves alone the character of a Player who left while absent', async () => {
    const { c, dm, bruna, character } = await table(s)
    await absent(s, c, dm, character)
    await role(s, c, dm, bruna, null)
    const session = await openLive(s, c, dm)
    await closeLive(s, c, dm, session)
    const left = await system(
      `select user_id, absent, is_active from ${s}.characters where id = $1`,
      [character],
    )
    expect(left.rows).toEqual([{ user_id: null, absent: true, is_active: false }])
  })

  it('does not close a session whose characters cannot come back', async () => {
    const { c, dm, character } = await table(s)
    await absent(s, c, dm, character)
    const session = await openLive(s, c, dm)
    await system(`create function pg_temp.broken() returns trigger language plpgsql as
      $f$ begin raise exception 'broken' using errcode = '22023'; end $f$`)
    await system(`create trigger zz_broken before update on ${s}.characters
      for each row execute function pg_temp.broken()`)
    try {
      await expect(closeLive(s, c, dm, session)).rejects.toThrow(/^broken$/)
    } finally {
      await system(`drop trigger zz_broken on ${s}.characters`)
      await system('drop function pg_temp.broken()')
    }
    await closeLive(s, c, dm, session)
    expect(await roster(c)).toEqual({ Bruna: 'active' })
  })

  it('lets a super admin finish inside the campaign and not outside', async () => {
    const { c, dm, character } = await table(s)
    await absent(s, c, dm, character)
    const admin = await user('admin')
    await system(`insert into ${priv(s)}.super_admins (user_id) values ($1)`, [admin])
    await asUser(admin)
    await expect(finish(c)).rejects.toThrow(forbidden)
    await db.query(`select ${s}.admin_enter_campaign($1)`, [c])
    await finish(c)
    expect(await roster(c)).toEqual({ Bruna: 'active' })
  })

  it('is for the DM of the campaign to say, and for nobody else', async () => {
    const { c, dm, bruna, sael, outsider, otherDm, character } = await dated(s)
    await absent(s, c, dm, character)
    await role(s, c, dm, sael, null)
    await asAnon()
    await expect(finish(c)).rejects.toThrow(/permission denied/)
    for (const actor of [bruna, sael, outsider, otherDm]) {
      await asUser(actor)
      await expect(finish(c)).rejects.toThrow(forbidden)
      await expect(finish(randomUUID())).rejects.toThrow(forbidden)
      await expect(finish(null)).rejects.toThrow(forbidden)
    }
    await asUser(dm)
    try {
      await db.query("select set_config('request.jwt.claims', $1, false)", [
        JSON.stringify({ client_id: randomUUID() }),
      ])
      await expect(finish(c)).rejects.toThrow(forbidden)
    } finally {
      await db.query("select set_config('request.jwt.claims', '', false)")
    }
    expect(await roster(c)).toEqual({ Bruna: 'absent' })
    const facts = await system(
      `select p.oid::regprocedure::text fn, p.prosecdef, p.proconfig, p.prosrc,
          has_function_privilege('anon', p.oid, 'execute') anon,
          has_function_privilege('authenticated', p.oid, 'execute') authenticated,
          exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) everyone
         from pg_proc p where p.oid = any($1::regprocedure[]) order by p.proname`,
      [[`${s}.finish_game(uuid)`, `${priv(s)}.game_finished(uuid)`]],
    )
    expect(facts.rows).toHaveLength(2)
    for (const [i, { prosrc, fn: _fn, ...rest }] of facts.rows.entries()) {
      expect(rest).toEqual({
        prosecdef: true,
        proconfig: ['search_path=""'],
        anon: false,
        authenticated: i === 0,
        everyone: false,
      })
      expect(prosrc).not.toMatch(s === 'pre' ? /\b(public|private)\./ : /\bpre(_private)?\./)
    }
  })
})

describe.each(schemas)('time zones in %s', (s) => {
  const setIn = async (d: Partial<Draft>) => {
    const { c, dm } = await table(s)
    await asUser(dm)
    return (await set(s, c, draft(d), null)).next!
  }
  /** The next day the clocks change within a year, in the first zone that has one. */
  const change = async (kind: 'gap' | 'twice') => {
    await asSystem()
    return (
      await db.query<{ zone: string; day: string; time: string }>(
        `select z.zone, d.day::date::text as day, z.time from (values ('Europe/Madrid', '02:30'),
             ('America/New_York', $1)) z(zone, time),
           generate_series(current_date + interval '1 day', current_date + interval '364 days', interval '1 day') d(day)
          where case $2 when 'gap'
            then ((d.day + z.time::time) at time zone z.zone at time zone z.zone)::time <> z.time::time
            else (((d.day + z.time::time) at time zone z.zone - interval '1 hour') at time zone z.zone)::time
              = z.time::time end
          order by z.zone desc, d.day limit 1`,
        [kind === 'gap' ? '02:30' : '01:30', kind],
      )
    ).rows[0]!
  }

  it('an hour the clocks skip becomes the next one, and the answer says so', async () => {
    const day = await change('gap')
    expect(await setIn(day)).toMatchObject({ day: day.day, time: '03:30' })
  })

  it('an hour that happens twice is the second', async () => {
    const day = await change('twice')
    const next = await setIn(day)
    expect(next).toMatchObject({ day: day.day, time: day.time })
    await asSystem()
    // An hour before it reads the same; an hour later it does not.
    const around = await scalar(
      `select to_char(($1::timestamptz - interval '1 hour') at time zone $2, 'HH24:MI') || ' '
         || to_char(($1::timestamptz + interval '1 hour') at time zone $2, 'HH24:MI') result`,
      [next.starts_at, day.zone],
    )
    expect(around.startsWith(`${day.time} `)).toBe(true)
    expect(around.endsWith(day.time)).toBe(false)
  })

  it('keeps the day and the hour of Auckland, whatever day it is elsewhere', async () => {
    const next = await setIn({ day: plus(20), time: '00:30', zone: 'Pacific/Auckland' })
    expect(next).toMatchObject({ day: plus(20), time: '00:30', time_zone: 'Pacific/Auckland' })
    expect(
      new Intl.DateTimeFormat('sv-SE', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'Pacific/Auckland',
      }).format(new Date(next.starts_at)),
    ).toBe(`${plus(20)} 00:30`)
    expect(new Date(next.starts_at).toISOString().slice(0, 10)).toBe(plus(19))
  })

  it('is over at midnight, or four hours after its hour when that is later', async () => {
    const hours = (n: Next) => (Date.parse(n.over_at) - Date.parse(n.starts_at)) / 3_600_000
    expect(hours(await setIn({ time: '00:30' }))).toBe(23.5)
    expect(hours(await setIn({ time: '19:00' }))).toBe(5)
    expect(hours(await setIn({ time: '20:00' }))).toBe(4)
    const late = await setIn({ time: '23:30' })
    expect(hours(late)).toBe(4)
    await asSystem()
    const over = (at: string) =>
      scalar<boolean>(
        `select ${priv(s)}.next_session_over(n, n.starts_at + $2::interval) result
           from ${priv(s)}.next_sessions n where n.id = $1`,
        [late.id, at],
      )
    expect(await over('3 hours 59 minutes 59 seconds')).toBe(false)
    expect(await over('4 hours')).toBe(true)
  })
})

describe('the functions, the two environments and the migration itself', () => {
  const rpcs = (s: Schema) => [
    `${s}.get_next_session(uuid)`,
    `${s}.set_next_session(uuid,date,time,text,text,text,uuid,integer,uuid)`,
    `${s}.remove_next_session(uuid,uuid,integer,uuid)`,
    `${s}.answer_next_session(uuid,uuid,integer,boolean,text,uuid)`,
  ]

  it.each(schemas)('%s: definer, empty search path, for signed-in accounts only', async (s) => {
    const facts = await system(
      `select p.oid::regprocedure::text as fn, p.prosecdef, p.proconfig, p.prosrc,
          has_function_privilege('anon', p.oid, 'execute') as anon,
          has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
          exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as everyone
         from pg_proc p where p.oid = any($1::regprocedure[])`,
      [rpcs(s)],
    )
    expect(facts.rows).toHaveLength(4)
    for (const { prosrc, fn, ...rest } of facts.rows) {
      expect(rest, String(fn)).toEqual({
        prosecdef: true,
        proconfig: ['search_path=""'],
        anon: false,
        authenticated: true,
        everyone: false,
      })
      expect(prosrc).not.toMatch(s === 'pre' ? /\b(public|private)\./ : /\bpre(_private)?\./)
    }
    const helpers = await system(
      `select p.proname, p.proconfig, p.prosrc,
          has_function_privilege('authenticated', p.oid, 'execute')
            or has_function_privilege('anon', p.oid, 'execute') as reachable
         from pg_proc p where p.pronamespace = $1::regnamespace and p.proname like 'next_session%'`,
      [priv(s)],
    )
    expect(helpers.rows).toHaveLength(10)
    for (const helper of helpers.rows) {
      expect(helper).toMatchObject({ proconfig: ['search_path=""'], reachable: false })
      if (s === 'pre') expect(helper.prosrc).not.toMatch(/\b(public|private)\./)
    }
  })

  it('a date in PRE leaves production alone, and the other way round', async () => {
    const pre = await dated('pre')
    const prod = await dated('public')
    await asUser(pre.dm)
    await expect(get('public', pre.c)).rejects.toThrow(forbidden)
    await asUser(prod.dm)
    await expect(get('pre', prod.c)).rejects.toThrow(forbidden)
    await asSystem()
    const ids = async (s: Schema) =>
      (await system(`select campaign_id from ${priv(s)}.next_sessions`)).rows.map(
        (r) => r.campaign_id,
      )
    expect(await ids('public')).not.toContain(pre.c)
    expect(await ids('pre')).not.toContain(prod.c)
  })

  it('goes with its campaign', async () => {
    const { c } = await dated('public', {}, true)
    await system('delete from public.character_events where campaign_id = $1', [c])
    await system('delete from public.campaigns where id = $1', [c])
    expect(await answers('public', c)).toEqual([])
    expect(
      (await system('select 1 from private.next_sessions where campaign_id = $1', [c])).rows,
    ).toEqual([])
  })

  it('runs twice without harm', async () => {
    const { c, dm, next } = await dated('public', {}, true)
    await asSystem()
    for (const file of [migration, comeBack, comeBack])
      await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
    await asUser(dm)
    expect((await get('public', c)).next).toEqual({ ...next, started: false })
    expect(await answers('public', c)).toHaveLength(2)
    const triggers = await system(
      `select n.nspname, count(*)::int n from pg_trigger g join pg_class r on r.oid = g.tgrelid
         join pg_namespace n on n.oid = r.relnamespace
        where g.tgname in ('next_session_follows_live', 'next_session_member_left')
          and n.nspname in ('public', 'pre') group by 1 order by 1`,
    )
    expect(triggers.rows).toEqual([
      { nspname: 'pre', n: 2 },
      { nspname: 'public', n: 2 },
    ])
  })

  it('stops when PRE lacks something it needs', async () => {
    await asSystem()
    for (const [file, missing] of [
      [migration, 'campaign_requests'],
      [comeBack, 'next_sessions'],
    ]) {
      await db.exec(`alter table pre_private.${missing} rename to ${missing}_gone`)
      try {
        await expect(db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))).rejects.toThrow(
          /Incomplete PRE prerequisites/,
        )
      } finally {
        await db.exec('rollback').catch(() => undefined)
        await db.exec(`alter table pre_private.${missing}_gone rename to ${missing}`)
      }
    }
  })
})
