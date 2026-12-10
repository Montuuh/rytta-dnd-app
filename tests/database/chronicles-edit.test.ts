import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-213 editing round: renaming or merging a place or a faction for everyone who has it, one
// title shared by a chapter and its episode, and episodes removed only when nothing names them.
const db = new PGlite()
type Json = Record<string, unknown>
type Person = Json & { id: string; revision: number; place: string; faction: string }
type Episode = Json & { id: string; number: number; title: string; revision: number }
type Chapter = Json & { id: string; revision: number; title: string; episode: number | null }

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
const scalar = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
async function refused(sql: string, args: unknown[] = [], pattern = /Forbidden|permission denied/) {
  await expect(db.query(sql, args)).rejects.toThrow(pattern)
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

let dmA: string, playerA: string, playerA2: string, dmB: string, outsider: string
let campaignA: string, campaignB: string

const savePerson = (id: string, extra: Json, c = campaignA) =>
  scalar<Person>('select public.save_chronicle_person($1, $2, null, $3) result', [
    c,
    id,
    JSON.stringify({
      name: 'Someone',
      aliases: [],
      role: '',
      faction: '',
      place: '',
      played_by: '',
      shape: 'circle',
      size: 2,
      first_episode: null,
      dm_only: false,
      ...extra,
    }),
  ])
const people = async (c = campaignA) =>
  (await scalar<{ people: Person[] }>('select public.get_chronicles($1) result', [c])).people
const episodes = async (c = campaignA) =>
  (await scalar<{ episodes: Episode[] }>('select public.get_chronicles($1) result', [c])).episodes
const rename = (field: string, from: string, to: string, only: string[] | null = null) =>
  scalar<{ people: Person[] }>('select public.rename_chronicle_group($1, $2, $3, $4, $5) result', [
    campaignA,
    field,
    from,
    to,
    only,
  ])
const saveEpisode = (id: string, revision: number | null, payload: Json) =>
  scalar<Episode>('select public.save_chronicle_episode($1, $2, $3, $4) result', [
    campaignA,
    id,
    revision,
    JSON.stringify({ played_on: null, ...payload }),
  ])
const create = (id: string, payload: Json) =>
  scalar<Chapter>('select public.create_chronicle_chapter($1, $2, $3) result', [
    campaignA,
    id,
    JSON.stringify({ episode: null, played_on: null, title: '', ...payload }),
  ])
const saveChapter = (id: string, revision: number, payload: Json) =>
  scalar<Chapter>('select public.save_chronicle_chapter($1, $2, $3, $4) result', [
    campaignA,
    id,
    revision,
    JSON.stringify({
      episode: null,
      title: '',
      summary: '',
      cover_id: null,
      body: { type: 'doc', content: [] },
      ...payload,
    }),
  ])
const chapter = (id: string) =>
  scalar<Chapter>('select public.get_chronicle_chapter($1, $2) result', [campaignA, id])
const removeEpisode = (id: string, revision: number, c = campaignA) =>
  scalar<Json>('select public.delete_chronicle_episode($1, $2, $3) result', [c, id, revision])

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
  for (const file of files) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))

  dmA = await user('dma')
  playerA = await user('playera')
  playerA2 = await user('playerb')
  dmB = await user('dmb')
  outsider = await user('outsider')
  campaignA = await campaign(dmA, 'Eryndor')
  campaignB = await campaign(dmB, 'Winter Keep')
  await join(campaignA, dmA, playerA)
  await join(campaignA, dmA, playerA2)
  await asUser(dmA)
  await db.query('select public.set_campaign_modules($1, $2)', [campaignA, ['chronicles']])
}, 180000)
afterAll(() => db.close())

describe('renaming a place or a faction (G1 A)', () => {
  const maren = randomUUID()
  const mauro = randomUUID()
  const spy = randomUUID()
  const gone = randomUUID()
  const bruna = randomUUID()
  const winter = randomUUID()

  beforeAll(async () => {
    await asUser(dmA)
    await savePerson(maren, { name: 'Maren', place: 'El mar' })
    await savePerson(mauro, { name: 'Mauro', place: 'El mar', faction: 'El grupo' })
    await savePerson(spy, { name: 'The spy', place: 'El mar', dm_only: true })
    const archived = await savePerson(gone, { name: 'Gone', place: 'El mar' })
    await db.query('select public.archive_chronicle_person($1, $2, $3, true)', [
      campaignA,
      gone,
      archived.revision,
    ])
    await savePerson(bruna, { name: 'Bruna', place: 'Eryndor' })
    await asUser(dmB)
    await savePerson(winter, { name: 'Winter', place: 'El mar' }, campaignB)
  })

  it('is closed to anon, outsiders, Players and another campaign’s DM', async () => {
    const call = 'select public.rename_chronicle_group($1, $2, $3, $4)'
    const args = [campaignA, 'place', 'El mar', 'La mar']
    await asAnon()
    await refused(call, args)
    await asUser(outsider)
    await refused(call, args, /Forbidden|Unavailable|permission denied/)
    await asUser(playerA)
    await refused(call, args)
    await asUser(dmB)
    await refused(call, args, /Forbidden|Unavailable|permission denied/)
    await asUser(dmA)
    expect((await people()).filter((p) => p.place === 'El mar')).toHaveLength(4)
  })

  it('renames the group for everyone who has it, hidden and archived people included', async () => {
    await asUser(dmA)
    const before = new Map((await people()).map((p) => [p.id, p.revision]))
    const result = await rename('place', 'El mar', 'La mar')
    expect(result.people.map((p) => p.id).sort()).toEqual([maren, mauro, spy, gone].sort())
    const after = await people()
    for (const id of [maren, mauro, spy, gone]) {
      const person = after.find((p) => p.id === id)!
      expect(person.place).toBe('La mar')
      expect(person.revision).toBe(before.get(id)! + 1)
    }
    expect(after.find((p) => p.id === mauro)!.faction).toBe('El grupo')
    expect(after.find((p) => p.id === bruna)!.place).toBe('Eryndor')
    // Another campaign keeps its own «El mar».
    await asUser(dmB)
    expect((await people(campaignB))[0]!.place).toBe('El mar')
  })

  it('logs each change in the person history, hidden for Players when the person is', async () => {
    await asUser(dmA)
    const log = await scalar<(Json & { action: string; snapshot: Json })[]>(
      'select public.list_chronicle_history($1, $2, $3) result',
      [campaignA, 'person', maren],
    )
    expect(log.at(-1) ?? log[0]).toBeTruthy()
    expect(
      log.some((entry) => entry.action === 'update' && entry.snapshot.place === 'La mar'),
    ).toBe(true)
    await asUser(playerA)
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'person', spy],
      /Unavailable|Forbidden/,
    )
  })

  it('merges into an existing group and undoes the merge with the moved people only', async () => {
    await asUser(dmA)
    const merged = await rename('place', 'La mar', 'Eryndor')
    const moved = merged.people.map((p) => p.id)
    expect((await people()).filter((p) => p.place === 'Eryndor')).toHaveLength(5)
    const undone = await rename('place', 'Eryndor', 'La mar', moved)
    expect(undone.people).toHaveLength(4)
    const now = await people()
    expect(now.find((p) => p.id === bruna)!.place).toBe('Eryndor')
    expect(now.filter((p) => p.place === 'La mar')).toHaveLength(4)
  })

  it('renames a faction, and leaves the cast as it was for the same name or bad input', async () => {
    await asUser(dmA)
    expect((await rename('faction', 'El grupo', 'Los Compañeros')).people).toHaveLength(1)
    expect((await rename('faction', 'Los Compañeros', 'Los Compañeros')).people).toHaveLength(0)
    expect((await rename('faction', 'Nobody has this', 'Other')).people).toHaveLength(0)
    await refused(
      'select public.rename_chronicle_group($1, $2, $3, $4)',
      [campaignA, 'role', 'a', 'b'],
      /Invalid request/,
    )
    await refused(
      'select public.rename_chronicle_group($1, $2, $3, $4)',
      [campaignA, 'place', 'La mar', '   '],
      /Invalid request/,
    )
    await refused(
      'select public.rename_chronicle_group($1, $2, $3, $4)',
      [campaignA, 'place', 'La mar', 'x'.repeat(61)],
      /Invalid request/,
    )
  })
})

describe('one title for a chapter and its episode (E2 A)', () => {
  const first = randomUUID()
  const second = randomUUID()
  const twin = randomUUID()

  it('names the episode after its chapter when the chapter is created and saved', async () => {
    await asUser(playerA)
    const made = await create(first, { episode: 1, title: 'La botella rota' })
    expect((await episodes()).find((e) => e.number === 1)!.title).toBe('La botella rota')
    await saveChapter(first, made.revision, { episode: 1, title: 'La botella' })
    expect((await episodes()).find((e) => e.number === 1)!.title).toBe('La botella')
    // An empty chapter title keeps the episode's.
    const current = await chapter(first)
    await saveChapter(first, current.revision, { episode: 1, title: '' })
    expect((await episodes()).find((e) => e.number === 1)!.title).toBe('La botella')
  })

  it('renames the chapter when its episode is renamed, unless someone holds the pen', async () => {
    await asUser(playerA)
    await db.query('select public.set_chronicle_pen($1, $2, $3)', [campaignA, first, 'release'])
    const episode = (await episodes()).find((e) => e.number === 1)!
    const before = await chapter(first)
    const renamed = await saveEpisode(episode.id, episode.revision, {
      number: 1,
      title: 'El contrato',
    })
    const after = await chapter(first)
    expect(after.title).toBe('El contrato')
    expect(after.revision).toBe(before.revision + 1)

    await asUser(playerA2)
    await db.query('select public.set_chronicle_pen($1, $2, $3)', [campaignA, first, 'take'])
    await asUser(playerA)
    await refused(
      'select public.save_chronicle_episode($1, $2, $3, $4)',
      [campaignA, episode.id, renamed.revision, JSON.stringify({ number: 1, title: 'X' })],
      /Pen taken/,
    )
    expect((await episodes()).find((e) => e.number === 1)!.title).toBe('El contrato')
    // D1 A: the pen holder waits too (their open editor would save the old title back); once
    // the pen is given back, the sheet renames the chapter.
    await asUser(playerA2)
    await refused(
      'select public.save_chronicle_episode($1, $2, $3, $4)',
      [campaignA, episode.id, renamed.revision, JSON.stringify({ number: 1, title: 'Por fin' })],
      /Pen taken/,
    )
    await db.query('select public.set_chronicle_pen($1, $2, $3)', [campaignA, first, 'release'])
    await saveEpisode(episode.id, renamed.revision, { number: 1, title: 'Por fin' })
    expect((await chapter(first)).title).toBe('Por fin')
  })

  it('keeps the titles apart when two chapters share an episode', async () => {
    await asUser(playerA)
    await create(second, { episode: 2, title: 'Primera parte' })
    await create(twin, { episode: 2, title: 'Segunda parte' })
    expect((await episodes()).find((e) => e.number === 2)!.title).toBe('Primera parte')
    const episode = (await episodes()).find((e) => e.number === 2)!
    await saveEpisode(episode.id, episode.revision, { number: 2, title: 'La sesión doble' })
    expect((await chapter(second)).title).toBe('Primera parte')
    expect((await chapter(twin)).title).toBe('Segunda parte')
  })

  it('leaves the episode alone when the chapter title is longer than an episode title', async () => {
    await asUser(playerA)
    const long = randomUUID()
    const title = 'L'.repeat(121)
    const made = await create(long, { episode: 3, title: 'Corto' })
    expect((await episodes()).find((e) => e.number === 3)!.title).toBe('Corto')
    await saveChapter(long, made.revision, { episode: 3, title })
    expect((await chapter(long)).title).toBe(title)
    expect((await episodes()).find((e) => e.number === 3)!.title).toBe('Corto')
  })
})

describe('removing an episode (E1 A)', () => {
  it('refuses while a chapter, a picture or a fact names it, and only for the DM', async () => {
    await asUser(playerA)
    const free = await saveEpisode(randomUUID(), null, { number: 40, title: 'Libre' })
    const told = await saveEpisode(randomUUID(), null, { number: 41, title: 'Con hecho' })
    const person = randomUUID()
    await savePerson(person, { name: 'Lilia' })
    await db.query('select public.save_chronicle_fact($1, $2, null, $3)', [
      campaignA,
      randomUUID(),
      JSON.stringify({
        person_id: person,
        kind: 'milestone',
        status: null,
        body: 'Echa las cartas',
        certainty: 'confirmed',
        from_episode: 41,
        until_episode: null,
        dm_only: false,
      }),
    ])
    const book = (await episodes()).find((e) => e.number === 1)!

    await refused('select public.delete_chronicle_episode($1, $2, $3)', [
      campaignA,
      free.id,
      free.revision,
    ])
    await asUser(dmB)
    await refused(
      'select public.delete_chronicle_episode($1, $2, $3)',
      [campaignA, free.id, free.revision],
      /Forbidden|Unavailable/,
    )
    await asAnon()
    await refused('select public.delete_chronicle_episode($1, $2, $3)', [
      campaignA,
      free.id,
      free.revision,
    ])

    await asUser(dmA)
    await refused(
      'select public.delete_chronicle_episode($1, $2, $3)',
      [campaignA, book.id, book.revision],
      /Episode in use/,
    )
    await refused(
      'select public.delete_chronicle_episode($1, $2, $3)',
      [campaignA, told.id, told.revision],
      /Episode in use/,
    )
    // A person's first appearance names an episode too.
    const first = await saveEpisode(randomUUID(), null, { number: 42, title: 'Aparece' })
    await savePerson(randomUUID(), { name: 'Maren', first_episode: 42 })
    await asUser(dmA)
    await refused(
      'select public.delete_chronicle_episode($1, $2, $3)',
      [campaignA, first.id, first.revision],
      /Episode in use/,
    )
    expect(await removeEpisode(free.id, free.revision)).toMatchObject({ deleted: true })
    expect((await episodes()).some((e) => e.number === 40)).toBe(false)
  })
})
