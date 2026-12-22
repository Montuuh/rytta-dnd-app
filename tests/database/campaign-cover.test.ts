import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-262 / RYT-251: the DM changes the cover after creation. The first campaign and its events exist
// before the migration, so what the wider kind check must keep is checked too.
const migration = '20270225120000_campaign_cover.sql'
const covers = ['city', 'coast', 'desert', 'forest', 'frost', 'mountains', 'swamp', 'underdark']
const kindsBefore = ['party_level', 'dice_settings', 'hit_dice_reset']
const db = new PGlite()
const schemas = ['public', 'pre'] as const
type Schema = (typeof schemas)[number]
type Json = Record<string, unknown>
type Answer = { cover: string | null; previous: string | null }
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

const emails = new Map<string, string>()
async function user(label: string) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await asSystem()
  await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())', [
    id,
    emails.get(id),
  ])
  return id
}
const setCover = (s: Schema, c: string, cover: string | null, id: string | null = randomUUID()) =>
  scalar<Answer>(`select ${s}.set_campaign_cover($1,$2,$3) result`, [c, cover, id])
const listed = async (s: Schema, c: string) =>
  (
    await db.query<{ cover: string | null }>(
      `select cover from ${s}.list_my_campaigns_with_modules() where id = $1`,
      [c],
    )
  ).rows[0]
/** The stored cover and the cover events, oldest first, read as the database owner. */
async function stored(s: Schema, c: string) {
  await asSystem()
  return {
    cover: await scalar<string | null>(`select cover result from ${s}.campaigns where id=$1`, [c]),
    events: (
      await db.query<{ actor_id: string | null; before: unknown; after: unknown }>(
        `select actor_id, before_value -> 'cover' as before, after_value -> 'cover' as after
           from ${s}.campaign_events where campaign_id=$1 and kind='cover' order by created_at, id`,
        [c],
      )
    ).rows,
  }
}
async function join(s: Schema, c: string, dm: string, who: string) {
  await asUser(dm)
  const invitation = await scalar(`select ${s}.invite_campaign_member($1,$2) result`, [
    c,
    emails.get(who),
  ])
  await asUser(who)
  await db.query(`select ${s}.respond_campaign_invitation($1,true)`, [invitation])
}
/** A campaign with its DM and a Player, another campaign with its own DM, and an outsider. */
async function table(s: Schema) {
  const dm = await user('dm')
  const player = await user('player')
  const outsider = await user('outsider')
  const otherDm = await user('otherdm')
  await asUser(dm)
  const c = await scalar(`select ${s}.create_campaign('Covers') result`)
  await asUser(otherDm)
  const other = await scalar(`select ${s}.create_campaign('Elsewhere') result`)
  await join(s, c, dm, player)
  return { c, other, dm, player, outsider, otherDm }
}

let veteran: { c: string; dm: string }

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

  const dm = await user('veteran')
  await asUser(dm)
  const c = await scalar("select public.create_campaign('Veteran') result")
  await asSystem()
  for (const kind of kindsBefore)
    await db.query(
      `insert into public.campaign_events(campaign_id, actor_id, kind, before_value, after_value)
         values ($1, $2, $3, '{}', '{}')`,
      [c, dm, kind],
    )
  veteran = { c, dm }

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

describe.each(schemas)('campaign cover in %s', (s) => {
  it('refuses anon, an outsider, a Player, a former DM and the DM of another campaign', async () => {
    const { c, other, dm, player, outsider, otherDm } = await table(s)
    const coDm = await user('codm')
    await join(s, c, dm, coDm)
    await asUser(dm)
    await db.query(`select ${s}.change_campaign_member($1,$2,'dm')`, [c, coDm])
    await asUser(coDm)
    const early = randomUUID()
    await setCover(s, c, 'coast', early)
    await asUser(dm)
    await db.query(`select ${s}.change_campaign_member($1,$2,null)`, [c, coDm])
    // A former DM does not get the first answer back by sending an old request again.
    await asUser(coDm)
    await expect(setCover(s, c, 'coast', early)).rejects.toThrow(/^Forbidden$/)

    await asAnon()
    await expect(setCover(s, c, 'frost')).rejects.toThrow(/permission denied/)
    for (const actor of [outsider, player, coDm, otherDm]) {
      await asUser(actor)
      await expect(setCover(s, c, 'frost')).rejects.toThrow(/^Forbidden$/)
      await expect(setCover(s, c, null)).rejects.toThrow(/^Forbidden$/)
      // The refusal comes before the value is looked at, and is the same for no campaign at all.
      await expect(setCover(s, c, 'moon')).rejects.toThrow(/^Forbidden$/)
      await expect(setCover(s, randomUUID(), 'frost')).rejects.toThrow(/^Forbidden$/)
    }
    await asUser(dm)
    await expect(setCover(s, other, 'frost')).rejects.toThrow(/^Forbidden$/)
    expect((await stored(s, c)).cover).toBe('coast')
    expect(await stored(s, other)).toEqual({ cover: null, events: [] })
  })

  it('gives no other way in: the column cannot be written directly', async () => {
    const { c, dm, player } = await table(s)
    for (const actor of [dm, player]) {
      await asUser(actor)
      await expect(
        db.query(`update ${s}.campaigns set cover='frost' where id=$1`, [c]),
      ).rejects.toThrow(/permission denied/)
      await expect(
        db.query(
          `insert into ${s}.campaign_events(campaign_id, actor_id, kind, before_value, after_value)
             values ($1,$2,'cover','{}','{}')`,
          [c, actor],
        ),
      ).rejects.toThrow(/permission denied/)
    }
  })

  it('stores each of the eight, answers what it replaced and reaches the whole table', async () => {
    const { c, dm, player } = await table(s)
    let previous: string | null = null
    for (const cover of covers) {
      await asUser(dm)
      expect(await setCover(s, c, cover)).toEqual({ cover, previous })
      await asUser(player)
      expect(await listed(s, c)).toEqual({ cover })
      previous = cover
    }
    const { events } = await stored(s, c)
    expect(events).toHaveLength(covers.length)
    expect(events[0]).toEqual({ actor_id: dm, before: null, after: 'city' })
    expect(events[1]).toEqual({ actor_id: dm, before: 'city', after: 'coast' })
  })

  it('undoes to exactly what there was, the derived painting (null) included', async () => {
    const { c, dm } = await table(s)
    await asUser(dm)
    const first = await setCover(s, c, 'swamp')
    expect(first).toEqual({ cover: 'swamp', previous: null })
    expect(await setCover(s, c, first.previous)).toEqual({ cover: null, previous: 'swamp' })
    expect(await listed(s, c)).toEqual({ cover: null })
    await setCover(s, c, 'coast')
    const second = await setCover(s, c, 'frost')
    await setCover(s, c, second.previous)
    expect((await stored(s, c)).cover).toBe('coast')
  })

  it('records nothing when the cover is already that one', async () => {
    const { c, dm } = await table(s)
    await asUser(dm)
    expect(await setCover(s, c, null)).toEqual({ cover: null, previous: null })
    await setCover(s, c, 'coast')
    expect(await setCover(s, c, 'coast')).toEqual({ cover: 'coast', previous: 'coast' })
    expect((await stored(s, c)).events).toHaveLength(1)
  })

  it('refuses a cover that is not one of the eight and a call without a request id', async () => {
    const { c, dm } = await table(s)
    await asUser(dm)
    for (const cover of ['moon', '', 'Coast', ' coast', '../coast', 'x'.repeat(5000)])
      await expect(setCover(s, c, cover)).rejects.toThrow(/^Invalid cover$/)
    await expect(setCover(s, c, 'coast', null)).rejects.toThrow(/^Invalid request$/)
    expect(await stored(s, c)).toEqual({ cover: null, events: [] })
  })

  it('answers a repeated request as the first time and refuses a mismatched one', async () => {
    const { c, other, dm, otherDm } = await table(s)
    const id = randomUUID()
    await asUser(dm)
    const answer = await setCover(s, c, 'coast', id)
    // Something else happened in between: the late retry neither applies again nor changes its answer.
    await setCover(s, c, 'frost')
    expect(await setCover(s, c, 'coast', id)).toEqual(answer)
    await expect(setCover(s, c, 'swamp', id)).rejects.toThrow(/^Request mismatch$/)
    await expect(setCover(s, c, null, id)).rejects.toThrow(/^Request mismatch$/)
    await asUser(otherDm)
    await expect(setCover(s, other, 'coast', id)).rejects.toThrow(/^Request mismatch$/)
    // Another campaign-level request cannot be replayed as a cover either.
    await asUser(dm)
    const level = randomUUID()
    await db.query(`select ${s}.set_party_level($1,3,$2)`, [c, level])
    await expect(setCover(s, c, 'coast', level)).rejects.toThrow(/^Request mismatch$/)
    const now = await stored(s, c)
    expect(now.cover).toBe('frost')
    expect(now.events).toHaveLength(2)
  })

  it('answers Forbidden for a deleted campaign, even to a repeated request', async () => {
    const { c, dm } = await table(s)
    const id = randomUUID()
    await asUser(dm)
    await setCover(s, c, 'coast', id)
    await asSystem()
    await db.query(`delete from ${s}.campaigns where id=$1`, [c])
    await asUser(dm)
    await expect(setCover(s, c, 'coast', id)).rejects.toThrow(/^Forbidden$/)
    await expect(setCover(s, c, 'frost')).rejects.toThrow(/^Forbidden$/)
  })

  it('lets only the DM read the events, and carries them in the account export', async () => {
    const { c, dm, player } = await table(s)
    await asUser(dm)
    await setCover(s, c, 'coast')
    const read = () => db.query(`select 1 from ${s}.campaign_events where campaign_id=$1`, [c])
    expect((await read()).rows).toHaveLength(1)
    const mine = await scalar<{ campaign_events: Json[] }>(`select ${s}.export_my_data() result`)
    expect(mine.campaign_events).toEqual([expect.objectContaining({ kind: 'cover' })])
    await asUser(player)
    expect((await read()).rows).toHaveLength(0)
  })

  it('keeps every kind the check allowed and still refuses any other', async () => {
    const { c, dm } = await table(s)
    await asSystem()
    const insert = (kind: string) =>
      db.query(
        `insert into ${s}.campaign_events(campaign_id, actor_id, kind, before_value, after_value)
           values ($1,$2,$3,'{}','{}')`,
        [c, dm, kind],
      )
    for (const kind of [...kindsBefore, 'cover']) await insert(kind)
    await expect(insert('covers')).rejects.toThrow(/campaign_events_kind_check/)
    expect(
      await scalar<number>(
        `select count(*)::int result from ${s}.campaign_events where campaign_id=$1`,
        [veteran.c],
      ),
    ).toBe(kindsBefore.length)
  })

  it('is a definer function with an empty search path, for signed-in accounts only', async () => {
    await asSystem()
    const fn = `${s}.set_campaign_cover(uuid,text,uuid)`
    const facts = await db.query(
      `select p.prosecdef, p.proconfig,
          has_function_privilege('anon', p.oid, 'execute') as anon,
          has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
          exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as everyone
         from pg_proc p where p.oid = $1::regprocedure`,
      [fn],
    )
    expect(facts.rows).toEqual([
      {
        prosecdef: true,
        proconfig: ['search_path=""'],
        anon: false,
        authenticated: true,
        everyone: false,
      },
    ])
    const source = await scalar(`select prosrc result from pg_proc where oid=$1::regprocedure`, [
      fn,
    ])
    // Each environment touches only its own schemas.
    if (s === 'pre') expect(source).not.toMatch(/\b(public|private)\./)
    else expect(source).not.toMatch(/\bpre(_private)?\./)
    expect(source).toContain(`${priv(s)}.is_campaign_dm`)
  })
})

describe('the two environments and the migration itself', () => {
  it('a change in PRE leaves production alone, and the other way round', async () => {
    await asUser(veteran.dm)
    await setCover('pre', veteran.c, 'coast')
    expect(await stored('public', veteran.c)).toEqual({ cover: null, events: [] })
    await asUser(veteran.dm)
    await setCover('public', veteran.c, 'frost')
    expect((await stored('pre', veteran.c)).cover).toBe('coast')
  })

  it('a super admin inside a campaign sets it as a DM, and the event names nobody', async () => {
    const { c, other } = await table('public')
    const admin = await user('admin')
    await asSystem()
    await db.query('insert into private.super_admins (user_id) values ($1)', [admin])
    await asUser(admin)
    await expect(setCover('public', c, 'coast')).rejects.toThrow(/^Forbidden$/)
    await db.query('select public.admin_enter_campaign($1)', [c])
    expect(await setCover('public', c, 'coast')).toEqual({ cover: 'coast', previous: null })
    await expect(setCover('public', other, 'coast')).rejects.toThrow(/^Forbidden$/)
    expect((await stored('public', c)).events).toEqual([
      { actor_id: null, before: null, after: 'coast' },
    ])
  })

  it('runs twice without harm, and stops when a stored check allows a kind it does not know', async () => {
    await asSystem()
    const sql = readFileSync(`supabase/migrations/${migration}`, 'utf8')
    await db.exec(sql)
    await db.exec(`alter table pre.campaign_events drop constraint campaign_events_kind_check;
      alter table pre.campaign_events add constraint campaign_events_kind_check
        check (kind in ('party_level', 'dice_settings', 'hit_dice_reset', 'cover', 'renamed'))`)
    await expect(db.exec(sql)).rejects.toThrow(
      /pre\.campaign_events_kind_check also allows renamed/,
    )
    await asUser(veteran.dm)
    expect((await setCover('public', veteran.c, 'frost')).cover).toBe('frost')
  })
})
