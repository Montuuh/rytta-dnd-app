import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-258: the cover's reads and writes, the summary of a session in its episode, and what the
// migrations leave untouched in a chronicle that already exists.
// The cases the client's lastTold passes too. A variable path: src resolves its imports as the bundler
// does, and this project does not.
const parityFile: string = '../../src/features/chronicles/domain/cover.fixture.ts'
const { lastToldCases } = (await import(parityFile)) as {
  lastToldCases: {
    name: string
    chapters: { episode: number | null; position: number; summary: string }[]
    told: number | null
  }[]
}
const firstMigration = '20270222120000_chronicle_cover.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type Schema = 'public' | 'pre'
type Step = { by: { id: string; name: string | null } | null; at: string | null } | null
type Shelf = {
  places: string[]
  existing: boolean
  steps: { told: Step; met: Step; photo: Step } | null
}
type Chapter = Json & {
  id: string
  episode: number | null
  title: string
  summary: string
  revision: number
  written: boolean
  shared?: boolean
  writer: Json | null
}
type Last = Json & { source: string; summary: string; title: string; episode: number | null }
type Closed = { session: Json; chapter: Chapter | null }

const hidden = (s: Schema) => (s === 'pre' ? 'pre_private' : 'private')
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
const system = async <T = unknown>(sql: string, args: unknown[] = []) => {
  await asSystem()
  return scalar<T>(sql, args)
}
const refused = (work: Promise<unknown>, pattern: RegExp) => expect(work).rejects.toThrow(pattern)

let admin: string,
  dm: string,
  bruna: string,
  sael: string,
  outsider: string,
  inactive: string,
  otherDm: string
async function user(label: string) {
  const id = randomUUID()
  await asSystem()
  await db.query(
    'insert into auth.users(id, email, email_confirmed_at, created_at) values ($1, $2, now(), now())',
    [id, `${label}-${id.slice(0, 8)}@example.com`],
  )
  return id
}
/** A campaign of the DM with two Players, an inactive member and the module on unless said. */
async function table(s: Schema, name: string, on = true) {
  await asUser(dm)
  const c = await scalar<string>(`select ${s}.create_campaign($1) result`, [name])
  await modules(s, c, on)
  await asSystem()
  for (const [who, active] of [
    [bruna, true],
    [sael, true],
    [inactive, false],
  ] as const)
    await db.query(
      `insert into ${s}.campaign_members (campaign_id, user_id, role, active) values ($1, $2, 'player', $3)`,
      [c, who, active],
    )
  return c
}
async function modules(s: Schema, c: string, on: boolean) {
  await asUser(dm)
  await db.query(`select ${s}.set_campaign_modules($1, $2)`, [
    c,
    on ? ['party', 'chronicles'] : ['party'],
  ])
}

const text = (value: string) => ({ type: 'text', text: value })
const doc = (...lines: string[]) => ({
  type: 'doc',
  content: lines.map((line, n) => ({
    type: 'paragraph',
    attrs: { id: `block-${n}` },
    ...(line ? { content: [text(line)] } : {}),
  })),
})
const person = (s: Schema, c: string, name: string, over: Json = {}, id: string = randomUUID()) =>
  scalar<Json & { id: string; revision: number }>(
    `select ${s}.save_chronicle_person($1, $2, $3, $4) result`,
    [
      c,
      id,
      over.expected ?? null,
      JSON.stringify({
        name,
        aliases: [],
        role: '',
        faction: '',
        place: '',
        played_by: '',
        shape: 'circle',
        size: 2,
        first_episode: null,
        dm_only: false,
        ...over,
      }),
    ],
  )
/** An album picture as add_chronicle_picture leaves it, without its files. */
async function picture(s: Schema, c: string, by: string, secret = false) {
  const id = randomUUID()
  await asSystem()
  await db.query(
    `insert into ${s}.chronicle_pictures (id, campaign_id, episode, width, height, bytes, full_path,
       thumb_path, dm_only, created_by) values ($1, $2, null, 10, 10, 100, 'x/full.webp', 'x/thumb.webp', $3, $4)`,
    [id, c, secret, by],
  )
  return id
}
const kindOf = async (s: Schema, c: string) => {
  const map = await scalar<{ kinds: { id: string; revision: number }[] }>(
    `select ${s}.get_chronicle_map($1, 'es') result`,
    [c],
  )
  return map.kinds
}
const thread = (s: Schema, c: string, from: string, to: string, kind: string, secret = false) =>
  scalar<Json & { id: string }>(`select ${s}.save_chronicle_thread($1, $2, null, $3) result`, [
    c,
    randomUUID(),
    JSON.stringify({
      from_person: from,
      to_person: to,
      kind_id: kind,
      motive: '',
      certainty: 'confirmed',
      from_episode: 1,
      until_episode: null,
      picture_id: null,
      dm_only: secret,
    }),
  ])

const chronicles = (s: Schema, c: string) =>
  scalar<Json & { shelf: Shelf }>(`select ${s}.get_chronicles($1) result`, [c])
const shelf = async (s: Schema, c: string) => (await chronicles(s, c)).shelf
const place = (s: Schema, c: string, name: string | null) =>
  scalar<Shelf>(`select ${s}.open_chronicle_place($1, $2) result`, [c, name])
const last = (s: Schema, c: string) =>
  scalar<Last | null>(`select ${s}.get_last_summary($1) result`, [c])
const recap = (s: Schema, c: string) =>
  scalar<string>(`select ${s}.get_shared_session_recap($1) result`, [c])
const write = (s: Schema, c: string, id: string, revision: number | null, payload: Json) =>
  scalar<Chapter>(`select ${s}.write_chronicle_summary($1, $2, $3, $4) result`, [
    c,
    id,
    revision,
    JSON.stringify(payload),
  ])
const tell = (s: Schema, c: string, episode: number | null, title: string, summary: string) =>
  write(s, c, randomUUID(), null, { episode, title, summary, cover_id: null, played_on: null })
const book = (s: Schema, c: string) =>
  scalar<{ chapters: Chapter[] }>(`select ${s}.get_chronicle_book($1) result`, [c])
const chapterOf = (s: Schema, c: string, id: string) =>
  scalar<Chapter & { body: Json; dm_notes?: Json[] }>(
    `select ${s}.get_chronicle_chapter($1, $2) result`,
    [c, id],
  )
const create = (s: Schema, c: string, id: string, episode: number | null, title = '') =>
  scalar<Chapter>(`select ${s}.create_chronicle_chapter($1, $2, $3) result`, [
    c,
    id,
    JSON.stringify({ episode, title, played_on: null }),
  ])
const save = (s: Schema, c: string, id: string, revision: number, payload: Json) =>
  scalar<Chapter>(`select ${s}.save_chronicle_chapter($1, $2, $3, $4) result`, [
    c,
    id,
    revision,
    JSON.stringify({
      episode: null,
      title: '',
      summary: '',
      cover_id: null,
      body: doc(),
      ...payload,
    }),
  ])
const pen = (s: Schema, c: string, id: string, action: string) =>
  db.query(`select ${s}.set_chronicle_pen($1, $2, $3)`, [c, id, action])
const note = async (s: Schema, c: string, body: string, secret = false) => {
  const answer = await scalar<{ session: { id: string; episode: number } }>(
    `select ${s}.add_chronicle_live_note($1, $2, $3) result`,
    [
      c,
      randomUUID(),
      JSON.stringify({ kind: 'text', body, dm_only: secret, noted_at: new Date().toISOString() }),
    ],
  )
  return answer.session
}
const close = (s: Schema, c: string, session: string, payload: Json, chapter = randomUUID()) =>
  scalar<Closed>(`select ${s}.close_chronicle_session($1, $2, $3, $4) result`, [
    c,
    session,
    chapter,
    JSON.stringify({ episode: 1, title: '', played_on: '2026-12-20', skip: [], ...payload }),
  ])
const journal = (
  s: Schema,
  c: string,
  revision: number,
  shared: string | null,
  extra = { note: '', scene: '', reward: '' },
  request = randomUUID(),
) =>
  scalar<{ revision: number }>(
    `select ${s}.save_session_continuity($1, $2, null, true, $3, $4, $5, $6, $7) result`,
    [c, revision, extra.note, extra.scene, extra.reward, shared, request],
  )
const continuity = (s: Schema, c: string) =>
  scalar<Json & { sharedRecap: string; revision: number; hasSummary: boolean }>(
    `select ${s}.get_session_continuity($1) result`,
    [c],
  )
const signals = async (s: Schema, c: string) => {
  await asSystem()
  const { rows } = await db.query<{ revision: number }>(
    `select revision::int, book_revision::int, live_revision::int from ${s}.chronicle_signals where campaign_id = $1`,
    [c],
  )
  return JSON.stringify(rows)
}
const stored = (s: Schema, id: string, column: string) =>
  system<string>(`select ${column}::text result from ${s}.chronicle_chapters where id = $1`, [id])

// ---------- What today's published client sends and parses, frozen here ----------

const oldAuthor = z.object({ id: z.uuid(), name: z.string().nullable() }).nullable()
const oldChapter = z.object({
  id: z.uuid(),
  position: z.number().int(),
  episode: z.number().int().nullable(),
  title: z.string(),
  summary: z.string(),
  cover: z.object({ id: z.uuid() }).nullable(),
  revision: z.number().int(),
  writer: oldAuthor,
  writer_since: z.string().nullable(),
  writer_seen_at: z.string().nullable(),
  request: z.object({ by: oldAuthor, at: z.string() }).nullable(),
  authors: z.array(oldAuthor),
  created_at: z.string(),
  updated_at: z.string(),
  updated_by: oldAuthor,
})
const oldClosed = z.object({
  session: z.object({
    id: z.uuid(),
    episode: z.number().int(),
    opened_at: z.string(),
    opened_by: oldAuthor,
    closed_at: z.string().nullable(),
    closed_by: oldAuthor,
    chapter_id: z.uuid().nullable(),
  }),
  chapter: oldChapter.nullable(),
})
const oldContinuity = z.object({
  lastEncounter: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  privateNote: z.string().max(2000),
  nextScene: z.string().max(2000),
  pendingReward: z.string().max(2000),
  sharedRecap: z.string().max(2000),
  revision: z.number().int().nonnegative(),
})
const oldChronicle = z.object({
  dm: z.boolean(),
  revision: z.number().int(),
  episodes: z.array(
    z.object({
      id: z.uuid(),
      number: z.number().int(),
      title: z.string(),
      played_on: z.string().nullable(),
      revision: z.number().int(),
    }),
  ),
  people: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      kind: z.enum(['person', 'faction']),
      dm_only: z.boolean(),
      note: z.string().nullable(),
      facts: z.array(z.object({ id: z.uuid() })),
    }),
  ),
  memberships: z.array(z.object({ id: z.uuid() })),
})

// ---------- What exists before the migrations ----------

const oldRecap = `${'The lamp went out over the water. '.repeat(60).slice(0, 1999)}.`
const before = {
  nine: '',
  secretOnly: '',
  empty: '',
  quiet: '',
  removed: '',
  bare: '',
  chapters: [] as string[],
}
const columnsBefore = new Map<string, string[]>()
/** md5 of every column a table had before the migrations, over all its rows. */
async function checksums() {
  await asSystem()
  // RYT-263 and RYT-265 add one quota each, RYT-264 two, RYT-266 three and RYT-276 four; every other
  // one must stay.
  const added = `where quota not in ('next_session_answers_per_minute', 'push_per_device_per_hour',
    'push_per_device_and_campaign_per_hour', 'stash_lots_per_campaign', 'shows_per_campaign',
    'shown_mb_per_campaign', 'shows_per_minute', 'failure_reports_per_day',
    'open_failure_reports_per_hour', 'failure_reports_kept', 'open_failure_reports_kept')`
  const sums: Record<string, string> = {}
  for (const [name, columns] of columnsBefore)
    sums[name] = (
      await db.query<{ sum: string }>(
        `select count(*) || ':' || md5(coalesce(string_agg(r.line, chr(10) order by r.line), '')) sum
           from (select jsonb_build_array(${columns.map((c) => `t."${c}"`).join(', ')})::text line from ${name} t
             ${name.endsWith('.quota_limits') ? added : ''}) r`,
      )
    ).rows[0]!.sum
  return sums
}
let sumsBefore: Record<string, string>, sumsAfter: Record<string, string>

async function nineEpisodes() {
  const c = await table('public', 'Nine nights')
  await asUser(dm)
  for (const [n, title] of ['The lamp house', 'Below the tide'].entries())
    await db.query('select public.save_chronicle_part($1, $2, null, $3)', [
      c,
      randomUUID(),
      JSON.stringify({ title: `${n + 1}. ${title}`, before: null }),
    ])
  const people = []
  for (const name of ['Olmo', 'Tirsa', 'Quenby']) people.push((await person('public', c, name)).id)
  const spy = (await person('public', c, 'Veld the unseen', { dm_only: true })).id
  await person('public', c, 'The Salt Court', { kind: 'faction' })
  const [kind] = await kindOf('public', c)
  await thread('public', c, people[0]!, people[1]!, kind!.id)
  await thread('public', c, people[0]!, spy, kind!.id, true)
  await picture('public', c, bruna)
  await picture('public', c, dm, true)
  for (let episode = 1; episode <= 9; episode++) {
    const id = randomUUID()
    before.chapters.push(id)
    await asUser(episode % 2 ? dm : bruna)
    await create('public', c, id, episode, `Night ${episode}`)
    await save('public', c, id, 1, {
      episode,
      title: `Night ${episode}`,
      summary: episode === 4 ? '' : `What happened on night ${episode}.`,
      body: episode === 5 ? doc('') : doc(`Page of night ${episode}.`, ''),
    })
    await pen('public', c, id, 'release')
  }
  await asUser(sael)
  await note('public', c, 'A bell under the water')
  await asUser(dm)
  await journal('public', c, 0, oldRecap, {
    note: 'Quenby lies',
    scene: 'The pier',
    reward: 'A pearl',
  })
  // A chapter deleted now comes back after the migrations from a row without their columns.
  before.removed = randomUUID()
  before.bare = randomUUID()
  for (const [id, body] of [
    [before.removed, doc('Torn page')],
    [before.bare, doc('')],
  ] as const) {
    await create('public', c, id, null, 'Aside')
    await save('public', c, id, 1, { title: 'Aside', body })
    await db.query('select public.delete_chronicle_chapter($1, $2, 2)', [c, id])
  }
  return c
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
  const apply = async (keep: (file: string) => boolean) => {
    for (const file of files.filter(keep))
      await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  }
  await apply((f) => f < firstMigration)
  admin = await user('admin')
  await asSystem()
  await db.query('insert into private.super_admins (user_id) values ($1)', [admin])
  dm = await user('dm')
  bruna = await user('bruna')
  sael = await user('sael')
  outsider = await user('outsider')
  inactive = await user('inactive')
  otherDm = await user('otherdm')

  before.nine = await nineEpisodes()
  before.empty = await table('public', 'Nothing yet')
  before.secretOnly = await table('public', 'Only the DM')
  await asUser(dm)
  await person('public', before.secretOnly, 'Nobody knows', { dm_only: true })
  await picture('public', before.secretOnly, dm, true)
  // A private chronicle: told by the DM with the module off, and no recap in the journal.
  before.quiet = await table('public', 'Kept to myself', false)
  await asUser(dm)
  const secret = randomUUID()
  await create('public', before.quiet, secret, 6, 'The DM knows')
  await save('public', before.quiet, secret, 1, {
    episode: 6,
    title: 'The DM knows',
    summary: 'The mayor is the ghost.',
  })

  await asSystem()
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const row of (
    await db.query<{ name: string; columns: string[] }>(
      `select format('%I.%I', n.nspname, c.relname) as name, array_agg(a.attname::text order by a.attnum) as columns
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        where c.relkind = 'r' and n.nspname in ('public', 'private', 'pre', 'pre_private')
        group by 1`,
    )
  ).rows)
    columnsBefore.set(row.name, row.columns)
  await db.exec(relaxQuotasSql)
  sumsBefore = await checksums()
  await apply((f) => f >= firstMigration)
  sumsAfter = await checksums()
}, 240000)
afterAll(() => db.close())

describe('a chronicle that already exists', () => {
  it('keeps every column of every table byte-equal, revisions, dates, signals and news included', () => {
    expect(columnsBefore.has('public.chronicle_chapters')).toBe(true)
    expect(columnsBefore.has('pre.chronicle_chapters')).toBe(true)
    expect(sumsBefore['public.chronicle_chapters']).toMatch(/^10:/)
    expect(sumsBefore['public.chronicle_people']).toMatch(/^6:/)
    expect(sumsBefore['private.player_news']).not.toMatch(/^0:/)
    expect(sumsBefore['private.session_publications']).toMatch(/^1:/)
    expect(sumsAfter).toEqual(sumsBefore)
  })

  it.each(['public', 'pre'] as const)('gets its four places and written pages in %s', async (s) => {
    await asSystem()
    const chapters = (
      await db.query<Json>(
        `select episode, written, shared_at from ${s}.chronicle_chapters where campaign_id = $1 order by episode`,
        [before.nine],
      )
    ).rows
    expect(chapters).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((episode) => ({
        episode,
        written: episode !== 5,
        shared_at: null,
      })),
    )
    expect(
      (await db.query(`select distinct origin from ${hidden(s)}.chronicle_places`)).rows,
    ).toEqual([{ origin: 'existing' }])
    for (const who of [dm, bruna]) {
      await asUser(who)
      expect(await shelf(s, before.nine)).toEqual({
        places: ['book', 'threads', 'album', 'cast'],
        existing: true,
        steps: null,
      })
      expect((await book(s, before.nine)).chapters).toHaveLength(9)
      expect(await last(s, before.nine)).toMatchObject({
        source: 'episode',
        episode: 9,
        summary: 'What happened on night 9.',
        chapter_id: before.chapters[8],
        recap: oldRecap,
      })
    }
  })

  it.each(['public', 'pre'] as const)(
    'tells a Player nothing of a chronicle that holds only DM content in %s',
    async (s) => {
      await asUser(bruna)
      const nothing = JSON.stringify(await chronicles(s, before.empty))
      expect(JSON.stringify(await chronicles(s, before.secretOnly))).toBe(nothing)
      await asUser(dm)
      expect(await shelf(s, before.secretOnly)).toMatchObject({
        places: ['album', 'cast'],
        existing: false,
        steps: { told: null, met: null, photo: null },
      })
    },
  )

  it.each(['public', 'pre'] as const)(
    'brings back a chapter deleted before the migration in %s',
    async (s) => {
      await asUser(dm)
      const restore = (id: string) =>
        scalar<Chapter>(`select ${s}.restore_chronicle_chapter($1, $2) result`, [before.nine, id])
      expect(await restore(before.removed)).toMatchObject({ written: true, shared: false })
      expect(await restore(before.bare)).toMatchObject({ written: false, shared: false })
    },
  )
})

describe.each(['public', 'pre'] as const)('the cover in %s', (s) => {
  let c: string
  const priv = hidden(s)
  const written = (id: string) => stored(s, id, 'written')

  describe('who reaches it', () => {
    beforeAll(async () => {
      c = await table(s, 'Doors')
    })
    const calls = (campaign: string): [string, unknown[]][] => [
      [`select ${s}.get_last_summary($1)`, [campaign]],
      [`select ${s}.get_shared_session_recap($1)`, [campaign]],
      [`select ${s}.open_chronicle_place($1, 'album')`, [campaign]],
      [
        `select ${s}.write_chronicle_summary($1, $2, null, $3)`,
        [campaign, randomUUID(), JSON.stringify({ episode: 1, title: 'x', summary: 'y' })],
      ],
      [`select ${s}.get_chronicles($1)`, [campaign]],
    ]

    it('refuses anon, outsiders, inactive members and other DMs, and writes nothing', async () => {
      await asAnon()
      for (const [sql, args] of calls(c)) await refused(db.query(sql, args), /permission denied/)
      for (const who of [outsider, inactive, otherDm]) {
        await asUser(who)
        for (const [sql, args] of calls(c)) await refused(db.query(sql, args), /Forbidden/)
        await refused(db.query(`select ${s}.get_last_summary(null)`), /Forbidden/)
        await refused(continuity(s, c), /Forbidden/)
        await refused(journal(s, c, 0, 'Not mine to write'), /Forbidden/)
      }
      for (const who of [bruna, sael]) {
        await asUser(who)
        await refused(close(s, c, randomUUID(), { summary: 'x' }), /Forbidden/)
        await refused(continuity(s, c), /Forbidden/)
        await refused(journal(s, c, 0, null), /Forbidden/)
      }
      expect(
        await system(
          `select (select count(*) from ${s}.chronicle_chapters where campaign_id = $1)
             + (select count(*) from ${priv}.chronicle_places where campaign_id = $1) result`,
          [c],
        ),
      ).toBe(0)
    })

    it('lets a super admin in only through admin access, as the DM and without a name', async () => {
      const id = await table(s, 'Visited', false)
      await asUser(admin)
      for (const [sql, args] of calls(id)) await refused(db.query(sql, args), /Forbidden/)
      await db.query(`select ${s}.admin_enter_campaign($1)`, [id])
      const made = await write(s, id, randomUUID(), null, {
        episode: 1,
        title: 'From outside',
        summary: 'Told by nobody.',
        share: true,
      })
      expect(made.shared).toBe(true)
      expect(await place(s, id, 'album')).toMatchObject({ places: ['album'] })
      expect(await last(s, id)).toMatchObject({ chapter_id: made.id, cover: null })
      await asUser(bruna)
      expect(await last(s, id)).toMatchObject({ author: { id: admin, name: null } })
      await asUser(admin)
      await db.query(`select ${s}.admin_exit_campaign($1)`, [id])
      for (const [sql, args] of calls(id)) await refused(db.query(sql, args), /Forbidden/)
    })

    it('stops an OAuth token before it reaches any of the three', async () => {
      for (const who of [dm, bruna])
        for (const fn of ['get_last_summary', 'write_chronicle_summary', 'open_chronicle_place']) {
          await asUser(who)
          await db.query(
            "select set_config('request.jwt.claims', $1, false), set_config('request.path', $2, false), set_config('request.headers', $3, false)",
            [
              JSON.stringify({ sub: who, role: 'authenticated', client_id: randomUUID() }),
              `/rpc/${fn}`,
              JSON.stringify({ 'content-profile': s }),
            ],
          )
          await refused(db.query('select mcp.check_request()'), /only through the MCP server/)
          await db.query(
            "select set_config('request.jwt.claims', '', false), set_config('request.headers', '{}', false)",
          )
          await db.query('select mcp.check_request()')
        }
    })

    it('fixes the search path, and gives the table and the helpers to nobody', async () => {
      await asSystem()
      const open = [
        'get_last_summary',
        'open_chronicle_place',
        'write_chronicle_summary',
        'get_chronicles',
        'close_chronicle_session',
        'save_session_continuity',
        'get_session_continuity',
        'get_shared_session_recap',
      ]
      const helpers = [
        'chronicle_body_written',
        'chronicle_chapter_written',
        'chronicle_place_visible',
        'chronicle_place_used',
        'chronicle_on_for_players',
        'chronicle_share_ends',
        'chronicle_note_places',
        'chronicle_module_on',
        'chronicle_last_told',
        'chronicle_share_summary',
        'chronicle_shelf',
        'chronicle_chapter_json',
      ]
      const rows = (
        await db.query<Json>(
          `select p.proname as name, p.prosecdef as definer, p.proconfig as config,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as member
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = $1 and p.proname = any($2)) or (n.nspname = $3 and p.proname = any($4))`,
          [s, open, priv, helpers],
        )
      ).rows
      expect(rows).toHaveLength(open.length + helpers.length)
      for (const row of rows) {
        expect(row).toMatchObject({
          config: ['search_path=""'],
          anon: false,
          member: open.includes(row.name as string),
          definer: row.name !== 'chronicle_body_written',
        })
      }
      for (const who of [dm, bruna]) {
        await asUser(who)
        for (const sql of [
          `select * from ${priv}.chronicle_places`,
          `delete from ${priv}.chronicle_places`,
          `select shared_at from ${s}.chronicle_chapters`,
          `select saved_at from ${priv}.session_publications`,
        ])
          await refused(db.exec(sql), /permission denied/)
      }
      expect(
        await system(`select relrowsecurity result from pg_class where oid = $1::regclass`, [
          `${priv}.chronicle_places`,
        ]),
      ).toBe(true)
    })
  })

  describe('the shelf', () => {
    it('does not move for a Player when the DM adds something hidden, and grows when revealed', async () => {
      c = await table(s, 'Veiled')
      await asUser(dm)
      const kinds = await kindOf(s, c)
      const [kind, other] = kinds
      await db.query(`select ${s}.set_chronicle_kind_secret($1, $2, $3, true)`, [
        c,
        other!.id,
        other!.revision,
      ])
      await asUser(bruna)
      const nothing = JSON.stringify(await chronicles(s, c))
      const still = await signals(s, c)
      await asUser(dm)
      const veld = await person(s, c, 'Veld', { dm_only: true })
      const nym = await person(s, c, 'Nym', { dm_only: true })
      await thread(s, c, veld.id, nym.id, kind!.id, true)
      const secret = await picture(s, c, dm, true)
      await asUser(dm)
      expect((await shelf(s, c)).places).toEqual(['threads', 'album', 'cast'])
      await asUser(bruna)
      expect(JSON.stringify(await chronicles(s, c))).toBe(nothing)
      expect(await signals(s, c)).toBe(still)
      expect(
        await system(
          `select count(*)::int result from ${priv}.chronicle_places where campaign_id = $1`,
          [c],
        ),
      ).toBe(0)

      // Revealed one by one: the thread waits for both of its people and for itself.
      await asUser(dm)
      await person(s, c, 'Veld', { expected: 1 }, veld.id)
      await asUser(bruna)
      expect(await shelf(s, c)).toMatchObject({
        places: ['cast'],
        steps: { met: { by: { id: dm } }, told: null, photo: null },
      })
      await asSystem()
      await db.query(`update ${s}.chronicle_threads set dm_only = false where campaign_id = $1`, [
        c,
      ])
      await asUser(bruna)
      expect((await shelf(s, c)).places).toEqual(['cast'])
      await asUser(dm)
      await person(s, c, 'Nym', { expected: 1 }, nym.id)
      await asUser(bruna)
      expect((await shelf(s, c)).places).toEqual(['threads', 'cast'])
      await asSystem()
      await db.query(`update ${s}.chronicle_pictures set dm_only = false where id = $1`, [secret])
      await asUser(bruna)
      expect((await shelf(s, c)).places).toEqual(['threads', 'album', 'cast'])
    })

    it('waits for a DM-only kind of thread to be shown', async () => {
      c = await table(s, 'Hidden kinds')
      await asUser(dm)
      const a = await person(s, c, 'Olmo')
      const b = await person(s, c, 'Tirsa')
      const [kind] = await kindOf(s, c)
      const secret = (value: boolean, revision: number) =>
        scalar<{ revision: number }>(
          `select ${s}.set_chronicle_kind_secret($1, $2, $3, $4) result`,
          [c, kind!.id, revision, value],
        )
      const now = await secret(true, kind!.revision)
      await thread(s, c, a.id, b.id, kind!.id)
      await asUser(sael)
      expect((await shelf(s, c)).places).toEqual(['cast'])
      await asUser(dm)
      await secret(false, now.revision)
      await asUser(sael)
      expect((await shelf(s, c)).places).toEqual(['threads', 'cast'])
    })

    it('records nothing of what was filled and hidden again while the module was off', async () => {
      c = await table(s, 'Rehearsal', false)
      await asUser(dm)
      const ghost = await person(s, c, 'Olmo')
      const id = await picture(s, c, dm)
      const page = randomUUID()
      await asUser(dm)
      await create(s, c, page, 1, 'Draft')
      await save(s, c, page, 1, { episode: 1, title: 'Draft', body: doc('A page') })
      await save(s, c, page, 2, { episode: 1, title: 'Draft', body: doc('') })
      await person(s, c, 'Olmo', { expected: 1, dm_only: true }, ghost.id)
      await asSystem()
      await db.query(`update ${s}.chronicle_pictures set dm_only = true where id = $1`, [id])
      const rows = () =>
        system(
          `select coalesce(string_agg(place || ':' || origin, ',' order by place), '') result
             from ${priv}.chronicle_places where campaign_id = $1`,
          [c],
        )
      expect(await rows()).toBe('')
      await modules(s, c, true)
      expect(await rows()).toBe('')
      await asUser(bruna)
      expect(await shelf(s, c)).toEqual({
        places: [],
        existing: false,
        steps: { told: null, met: null, photo: null },
      })
      // What Players find when the module is turned on is recorded then, and stays.
      await modules(s, c, false)
      await asSystem()
      await db.query(`update ${s}.chronicle_pictures set dm_only = false where id = $1`, [id])
      expect(await rows()).toBe('')
      await modules(s, c, true)
      expect(await rows()).toBe('album:used')
      await asSystem()
      await db.query(`delete from ${s}.chronicle_pictures where id = $1`, [id])
      await asUser(bruna)
      expect((await shelf(s, c)).places).toEqual(['album'])
    })

    it('keeps a place that was opened, and one whose last element went', async () => {
      c = await table(s, 'Doors that stay')
      await asUser(sael)
      const first = await signals(s, c)
      await asUser(sael)
      expect(await place(s, c, 'album')).toMatchObject({ places: ['album'], existing: false })
      const opened = await signals(s, c)
      expect(opened).not.toBe(first)
      await asUser(bruna)
      expect(await place(s, c, 'album')).toMatchObject({ places: ['album'] })
      expect(await signals(s, c)).toBe(opened)
      await asUser(bruna)
      for (const wrong of ['cover', '', null]) await refused(place(s, c, wrong), /Invalid request/)
      // Opening it is not a photo: the step ticks with the picture and stays when it is purged.
      expect((await shelf(s, c)).steps).toMatchObject({ photo: null })
      const id = await picture(s, c, bruna)
      await asUser(sael)
      expect((await shelf(s, c)).steps).toMatchObject({ photo: { by: { id: bruna } } })
      await asSystem()
      await db.query(`delete from ${s}.chronicle_pictures where id = $1`, [id])
      await asUser(sael)
      expect(await shelf(s, c)).toMatchObject({
        places: ['album'],
        steps: { photo: { by: null, at: null } },
      })
    })

    it('ticks the three steps on what Players see and ends when they are done', async () => {
      c = await table(s, 'First night')
      await asUser(bruna)
      expect(await shelf(s, c)).toEqual({
        places: [],
        existing: false,
        steps: { told: null, met: null, photo: null },
      })
      await asUser(dm)
      await person(s, c, 'The Salt Court', { kind: 'faction' })
      expect((await shelf(s, c)).steps).toMatchObject({ met: null })
      await asUser(sael)
      const before = await signals(s, c)
      await asUser(sael)
      await tell(s, c, 1, 'The pier', 'We met at the pier.')
      expect(await signals(s, c)).not.toBe(before)
      await asUser(sael)
      await person(s, c, 'Olmo')
      expect((await shelf(s, c)).steps).toMatchObject({
        told: { by: { id: sael } },
        met: { by: { id: sael } },
        photo: null,
      })
      await picture(s, c, bruna)
      for (const who of [dm, bruna]) {
        await asUser(who)
        expect(await shelf(s, c)).toEqual({
          places: ['album', 'cast'],
          existing: false,
          steps: null,
        })
      }
    })

    it('ends the steps at the second told episode, and grows the Libro with the first page', async () => {
      c = await table(s, 'No photos here')
      await asUser(bruna)
      const one = await tell(s, c, 1, 'One', 'First night.')
      expect((await shelf(s, c)).places).toEqual([])
      expect((await shelf(s, c)).steps).not.toBeNull()
      await pen(s, c, one.id, 'take')
      const still = await signals(s, c)
      await asUser(bruna)
      await save(s, c, one.id, one.revision, {
        episode: 1,
        title: 'One',
        summary: 'First night.',
        body: doc('A page.'),
      })
      expect(JSON.parse(await signals(s, c))[0].revision).toBe(JSON.parse(still)[0].revision + 1)
      await asUser(bruna)
      expect(await shelf(s, c)).toMatchObject({ places: ['book'] })
      expect((await shelf(s, c)).steps).not.toBeNull()
      await tell(s, c, 2, 'Two', 'Second night.')
      expect((await shelf(s, c)).steps).toBeNull()
    })

    it('knows a page from an empty one', async () => {
      await asSystem()
      const cases: [Json, boolean][] = [
        [{ type: 'doc', content: [] }, false],
        [{ type: 'doc' }, false],
        [doc('', ''), false],
        [doc('   '), false],
        [doc('', 'word'), true],
        [
          { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'hardBreak' }] }] },
          false,
        ],
        [
          {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'mention', attrs: { id: randomUUID() } }] },
            ],
          },
          true,
        ],
        [{ type: 'doc', content: [{ type: 'asterism' }] }, true],
      ]
      for (const [body, answer] of cases)
        expect(
          await scalar(`select ${priv}.chronicle_body_written($1) result`, [JSON.stringify(body)]),
          JSON.stringify(body),
        ).toBe(answer)
    })
  })

  describe('writing a summary', () => {
    beforeAll(async () => {
      c = await table(s, 'Many hands')
    })

    it('creates one chapter per episode and answers a repeat with the same row', async () => {
      await asUser(bruna)
      const id = randomUUID()
      const payload = {
        episode: 3,
        title: 'The black tide',
        summary: ' Line one.\nLine two. ',
        cover_id: null,
        played_on: '2026-12-19',
      }
      const made = await write(s, c, id, null, payload)
      expect(made).toMatchObject({
        id,
        episode: 3,
        title: 'The black tide',
        summary: 'Line one.\nLine two.',
        written: false,
        writer: null,
        updated_by: { id: bruna },
      })
      expect(made).not.toHaveProperty('shared')
      expect(await write(s, c, id, null, payload)).toEqual(made)
      await refused(write(s, c, id, null, { ...payload, summary: 'Other' }), /Stale revision/)
      expect((await chronicles(s, c)).episodes).toMatchObject([
        { number: 3, title: 'The black tide', played_on: '2026-12-19' },
      ])
      for (const who of [sael, dm]) {
        await asUser(who)
        await refused(write(s, c, id, null, payload), /Stale revision/)
        await refused(tell(s, c, 3, 'Mine', 'Also mine'), /Stale revision/)
      }
      expect((await book(s, c)).chapters).toHaveLength(1)
    })

    it('leaves the body byte-equal and keeps the words of the author before', async () => {
      await asUser(bruna)
      const id = randomUUID()
      await create(s, c, id, 4, 'Salt')
      await save(s, c, id, 1, {
        episode: 4,
        title: 'Salt',
        summary: 'Bruna wrote this.',
        body: doc('A long page.', '', 'Its end.'),
      })
      await pen(s, c, id, 'release')
      const body = await stored(s, id, 'body')
      await asUser(sael)
      const next = await write(s, c, id, 2, { summary: 'Sael wrote this.' })
      expect(next).toMatchObject({
        episode: 4,
        title: 'Salt',
        summary: 'Sael wrote this.',
        revision: 3,
        written: true,
        writer: null,
      })
      expect(await stored(s, id, 'body')).toBe(body)
      await asSystem()
      expect(
        (
          await db.query(
            `select summary, author from ${priv}.chronicle_chapter_versions where chapter_id = $1 order by id`,
            [id],
          )
        ).rows,
      ).toEqual([
        { summary: 'Bruna wrote this.', author: bruna },
        { summary: 'Sael wrote this.', author: sael },
      ])
      // The first answer was lost: the same save again is not a conflict with oneself.
      await asUser(sael)
      expect(await write(s, c, id, 2, { summary: 'Sael wrote this.' })).toEqual(next)
      const kept = await stored(s, id, 'to_jsonb(chronicle_chapters)')
      await asUser(bruna)
      await refused(write(s, c, id, 2, { summary: 'Too late.' }), /Stale revision/)
      await refused(write(s, c, id, 3, { episode: 3 }), /Stale revision/)
      expect(await stored(s, id, 'to_jsonb(chronicle_chapters)')).toBe(kept)
    })

    it('waits for the pen of a Player who writes; the DM takes it', async () => {
      await asUser(bruna)
      const id = randomUUID()
      await create(s, c, id, 5, 'Hers')
      await asUser(sael)
      await refused(write(s, c, id, 1, { summary: 'Mine' }), /Pen taken/)
      await asSystem()
      await db.query(
        `update ${s}.chronicle_chapters set writer_seen_at = now() - interval '3 minutes' where id = $1`,
        [id],
      )
      await asUser(sael)
      expect(await write(s, c, id, 1, { summary: 'Idle pen' })).toMatchObject({ revision: 2 })
      await asUser(bruna)
      await pen(s, c, id, 'take')
      await asUser(dm)
      expect(await write(s, c, id, 2, { summary: 'The DM' })).toMatchObject({
        revision: 3,
        writer: null,
        shared: true,
      })
    })

    it('refuses what is not valid or not of this campaign', async () => {
      const other = await table(s, 'Next door')
      const theirs = await picture(s, other, dm)
      const secret = await picture(s, c, dm, true)
      const mine = await picture(s, c, bruna)
      await asUser(dm)
      const far = await tell(s, other, 1, 'Far', 'Far away.')
      await asUser(bruna)
      await refused(write(s, c, far.id, far.revision, { summary: 'x' }), /Unavailable/)
      await refused(write(s, c, far.id, null, { title: '', summary: 'x' }), /Invalid request/)
      await refused(write(s, c, randomUUID(), 1, { summary: 'x' }), /Unavailable/)
      const id = randomUUID()
      const good = { episode: 7, title: 'Seven', summary: 'Told.', cover_id: null }
      for (const bad of [
        { summary: 'x'.repeat(601) },
        { summary: null },
        { summary: 7 },
        { title: 'x'.repeat(161) },
        { title: null },
        { episode: 0 },
        { episode: 1000 },
        { cover_id: 'no' },
        { cover_id: theirs },
        { cover_id: secret },
      ])
        await refused(write(s, c, id, null, { ...good, ...bad }), /Invalid request/)
      await refused(write(s, c, id, null, [] as unknown as Json), /Invalid request/)
      const made = await write(s, c, id, null, { ...good, cover_id: mine })
      expect(made).toMatchObject({ cover: { id: mine } })
      // A cover the DM hid since is kept by a Player who cannot see it.
      await asSystem()
      await db.query(`update ${s}.chronicle_pictures set dm_only = true where id = $1`, [mine])
      await asUser(sael)
      const saved = await write(s, c, id, made.revision, { summary: 'Again.', cover_id: null })
      expect(saved.cover).toBeNull()
      // The same save again: they cannot see the cover it kept, and it is still their save.
      expect(await write(s, c, id, made.revision, { summary: 'Again.', cover_id: null })).toEqual(
        saved,
      )
      expect((await last(s, c))!.cover).toBeNull()
      expect(JSON.stringify([saved, await last(s, c)])).not.toContain(mine)
      expect(await stored(s, id, 'cover_id')).toBe(mine)
    })

    it('keeps share for the DM', async () => {
      const id = randomUUID()
      const payload = { episode: 12, title: '', summary: 'x', cover_id: null }
      await asUser(bruna)
      for (const share of [true, false])
        await refused(write(s, c, id, null, { ...payload, share }), /Forbidden/)
      await asUser(dm)
      await refused(write(s, c, id, null, { ...payload, share: 'yes' }), /Invalid request/)
    })
  })

  describe('the last time', () => {
    let parity: string
    beforeAll(async () => {
      parity = await table(s, 'Parity')
    })
    it.each(lastToldCases)('reads $name as the client does', async ({ chapters, told }) => {
      const id = parity
      const ids: string[] = []
      await asSystem()
      await db.query(`delete from ${s}.chronicle_chapters where campaign_id = $1`, [id])
      for (const chapter of chapters) {
        ids.push(randomUUID())
        await db.query(
          `insert into ${s}.chronicle_chapters (id, campaign_id, position, episode, summary) values ($1, $2, $3, $4, $5)`,
          [ids.at(-1), id, chapter.position, chapter.episode, chapter.summary],
        )
      }
      expect(await scalar(`select ${priv}.chronicle_last_told($1, false) result`, [id])).toBe(
        told === null ? null : ids[told],
      )
      expect(await scalar(`select ${priv}.chronicle_last_told($1, true) result`, [id])).toBeNull()
    })

    it('with the module off gives a Player only what was shared, without its ids', async () => {
      c = await table(s, 'Curtain', false)
      await asUser(dm)
      const cover = await picture(s, c, dm)
      await asUser(dm)
      const secret = await tell(s, c, 5, 'Behind the curtain', 'The duke did it.')
      expect(secret.shared).toBe(false)
      for (const [sql, args] of [
        [`select ${s}.get_chronicles($1)`, [c]],
        [`select ${s}.get_chronicle_book($1)`, [c]],
        [`select ${s}.open_chronicle_place($1, 'cast')`, [c]],
        [
          `select ${s}.write_chronicle_summary($1, $2, null, '{"title":"","summary":"x"}')`,
          [c, randomUUID()],
        ],
        [
          `select ${s}.write_chronicle_summary($1, $2, $3, '{"summary":"x"}')`,
          [c, secret.id, secret.revision],
        ],
      ] as [string, unknown[]][]) {
        await asUser(bruna)
        await refused(db.query(sql, args), /Forbidden/)
      }
      expect(await last(s, c)).toBeNull()
      expect(await recap(s, c)).toBe('')

      await asUser(dm)
      const shared = await write(s, c, randomUUID(), null, {
        episode: 4,
        title: 'At the inn',
        summary: 'You slept at the inn.',
        cover_id: cover,
        played_on: '2026-12-18',
        share: true,
      })
      expect(shared.shared).toBe(true)
      await asUser(bruna)
      const seen = await last(s, c)
      expect(Object.keys(seen!).sort()).toEqual(
        ['at', 'author', 'episode', 'played_on', 'source', 'summary', 'title'].sort(),
      )
      expect(seen).toMatchObject({
        source: 'episode',
        episode: 4,
        title: 'At the inn',
        summary: 'You slept at the inn.',
        played_on: '2026-12-18',
        author: { id: dm },
      })
      expect(JSON.stringify(seen)).not.toMatch(new RegExp(`${cover}|${shared.id}|duke|curtain`))
      expect(await recap(s, c)).toBe('You slept at the inn.')
      // The DM reads their own chronicle.
      await asUser(dm)
      expect(await last(s, c)).toMatchObject({ episode: 5, chapter_id: secret.id })

      // Taking it back, by the box or by emptying the text, leaves nothing to read.
      const taken = await write(s, c, shared.id, shared.revision, { share: false })
      expect(taken.shared).toBe(false)
      await asUser(bruna)
      expect(await last(s, c)).toBeNull()
      await asUser(dm)
      const again = await write(s, c, shared.id, taken.revision, { summary: 'Back.', share: true })
      const blank = await write(s, c, shared.id, again.revision, { summary: '', share: true })
      expect(blank.shared).toBe(false)
      await write(s, c, shared.id, blank.revision, { summary: 'Written in private.' })
      await asUser(bruna)
      expect(await last(s, c)).toBeNull()

      // With the module on they read the last told episode, as in the Libro.
      await modules(s, c, true)
      await asUser(bruna)
      expect(await last(s, c)).toMatchObject({ episode: 5, chapter_id: secret.id, recap: null })
    })

    describe('a shared text changed with the module off', () => {
      const seen = async () => {
        await asUser(bruna)
        const answer = await last(s, c)
        await asUser(dm)
        return answer?.summary ?? null
      }
      const share = async (episode: number) => {
        await asUser(dm)
        const made = await write(s, c, randomUUID(), null, {
          episode,
          title: `Shared ${episode}`,
          summary: `Open words ${episode}.`,
          share: true,
        })
        expect(await seen()).toBe(`Open words ${episode}.`)
        return made
      }
      beforeAll(async () => {
        c = await table(s, 'Second thoughts', false)
      })

      it('is private again through the Libro: its summary, its title, or blanked first', async () => {
        for (const change of [
          { summary: 'The duke did it.' },
          { title: 'The duke did it' },
          { summary: '' },
        ]) {
          const made = await share(1)
          await pen(s, c, made.id, 'take')
          const kept = { episode: 1, title: made.title, summary: made.summary }
          const same = await save(s, c, made.id, made.revision, { ...kept, body: doc('My notes') })
          expect(await seen()).toBe('Open words 1.')
          const next = await save(s, c, made.id, same.revision, { ...kept, ...change })
          expect(next.shared).toBe(false)
          expect(await seen()).toBeNull()
          await save(s, c, made.id, next.revision, {
            ...kept,
            title: 'x',
            summary: 'Written after.',
          })
          expect(await seen()).toBeNull()
          await db.query(`select ${s}.delete_chronicle_chapter($1, $2, $3)`, [
            c,
            made.id,
            next.revision + 1,
          ])
        }
      })

      it('is private again through a save without share, and shared by a new one with it', async () => {
        const made = await share(2)
        const next = await write(s, c, made.id, made.revision, { summary: 'For me.' })
        expect(next.shared).toBe(false)
        expect(await seen()).toBeNull()
        const cover = await picture(s, c, dm)
        await asUser(dm)
        const again = await write(s, c, made.id, next.revision, {
          summary: 'For all.',
          share: true,
        })
        expect(await seen()).toBe('For all.')
        // The cover is not part of what they read.
        const pictured = await write(s, c, made.id, again.revision, { cover_id: cover })
        expect(pictured.shared).toBe(true)
        expect(await seen()).toBe('For all.')
        await write(s, c, made.id, pictured.revision, { title: 'The duke' })
        expect(await seen()).toBeNull()
      })

      it('is private again when a version is restored or its episode renamed', async () => {
        const made = await share(3)
        const other = await write(s, c, made.id, made.revision, { summary: 'Draft words.' })
        const now = await write(s, c, made.id, other.revision, {
          summary: 'Open words again.',
          share: true,
        })
        // Another version of the same author, as a later writing session leaves it.
        await asSystem()
        await db.query(
          `insert into ${priv}.chronicle_chapter_versions (campaign_id, chapter_id, id, action, episode, title, summary, body, author)
             select campaign_id, chapter_id, 90, 'write', episode, title, 'Draft words.', body, author
               from ${priv}.chronicle_chapter_versions where chapter_id = $1 order by id limit 1`,
          [made.id],
        )
        expect(await seen()).toBe('Open words again.')
        const restored = await scalar<Chapter>(
          `select ${s}.restore_chronicle_chapter_version($1, $2, 90, $3) result`,
          [c, made.id, now.revision],
        )
        expect(restored).toMatchObject({ summary: 'Draft words.', shared: false })
        expect(await seen()).toBeNull()

        await write(s, c, made.id, restored.revision, { summary: 'Once more.', share: true })
        expect(await seen()).toBe('Once more.')
        const episode = (
          await scalar<{ episodes: { id: string; number: number; revision: number }[] }>(
            `select ${s}.get_chronicles($1) result`,
            [c],
          )
        ).episodes.find((e) => e.number === 3)!
        await db.query(`select ${s}.save_chronicle_episode($1, $2, $3, $4)`, [
          c,
          episode.id,
          episode.revision,
          JSON.stringify({ number: 3, title: 'The duke did it', played_on: null }),
        ])
        expect(await stored(s, made.id, 'title')).toBe('The duke did it')
        expect(await seen()).toBeNull()
      })

      it('comes back from the deleted chapters as it left: shared, or private', async () => {
        const made = await share(4)
        const restore = async (revision: number) => {
          await db.query(`select ${s}.delete_chronicle_chapter($1, $2, $3)`, [c, made.id, revision])
          expect(await seen()).toBeNull()
          return scalar<Chapter>(`select ${s}.restore_chronicle_chapter($1, $2) result`, [
            c,
            made.id,
          ])
        }
        const back = await restore(made.revision)
        expect(await seen()).toBe('Open words 4.')
        const secret = await write(s, c, made.id, back.revision, { summary: 'For me.' })
        expect(await restore(secret.revision)).toMatchObject({ shared: false })
        expect(await seen()).toBeNull()
      })

      it('goes out as the table read it: what changes with the module on stays shared', async () => {
        const made = await share(5)
        await modules(s, c, true)
        await asUser(sael)
        await pen(s, c, made.id, 'take')
        const next = await save(s, c, made.id, made.revision, {
          episode: 5,
          title: 'Ours',
          summary: 'The table wrote this.',
        })
        await pen(s, c, made.id, 'release')
        await modules(s, c, false)
        expect(await seen()).toBe('The table wrote this.')
        await write(s, c, made.id, next.revision, { summary: 'For me.' })
        // Seen in the Libro or not, turning the module on and off never marks it.
        await modules(s, c, true)
        await modules(s, c, false)
        expect(await seen()).toBeNull()
      })

      it('honours a share sent with a repeated save', async () => {
        await asUser(dm)
        const id = randomUUID()
        const sent = { episode: 6, title: 'Six', summary: 'Sixth.' }
        const made = await write(s, c, id, null, { ...sent, share: true })
        expect(await seen()).toBe('Sixth.')
        expect(await write(s, c, id, null, { ...sent, share: false })).toEqual({
          ...made,
          shared: false,
        })
        expect(await seen()).toBeNull()
        const next = await write(s, c, id, made.revision, { summary: 'Better.', share: true })
        expect(await seen()).toBe('Better.')
        expect(await write(s, c, id, made.revision, { summary: 'Better.' })).toEqual(next)
        expect(
          await write(s, c, id, made.revision, { summary: 'Better.', share: false }),
        ).toMatchObject({ revision: next.revision, shared: false })
        expect(await seen()).toBeNull()
      })
    })

    it('goes on reading what the table told when the module is turned off later', async () => {
      c = await table(s, 'Lights out')
      await asUser(sael)
      await tell(s, c, 1, 'Dusk', 'We lit the lamp.')
      await modules(s, c, false)
      await asUser(bruna)
      expect(await last(s, c)).toMatchObject({ summary: 'We lit the lamp.', author: { id: sael } })
      expect(await last(s, c)).not.toHaveProperty('chapter_id')
    })
  })

  describe('the recap of the journal', () => {
    it('stays whole when the journal sends null, and goes only with an empty text', async () => {
      c = await table(s, 'Old words')
      await asUser(dm)
      expect(await continuity(s, c)).toMatchObject({ sharedRecap: '', hasSummary: false })
      await journal(s, c, 0, oldRecap)
      const request = randomUUID()
      await journal(s, c, 1, null, { note: 'a', scene: 'b', reward: 'c' }, request)
      expect(await journal(s, c, 1, null, { note: 'a', scene: 'b', reward: 'c' }, request)).toEqual(
        {
          revision: 2,
        },
      )
      expect(await continuity(s, c)).toMatchObject({ sharedRecap: oldRecap, hasSummary: true })
      await asUser(bruna)
      expect(await last(s, c)).toMatchObject({
        source: 'recap',
        summary: oldRecap,
        episode: null,
        chapter_id: null,
        cover: null,
      })
      await modules(s, c, false)
      await asUser(bruna)
      expect(await last(s, c)).not.toHaveProperty('recap')
      expect(await recap(s, c)).toBe(oldRecap)
      await modules(s, c, true)

      await asUser(bruna)
      const told = await tell(s, c, 1, 'New', 'The first new summary.')
      expect(await last(s, c)).toMatchObject({
        source: 'episode',
        summary: told.summary,
        recap: oldRecap,
      })
      // The DM's box keeps the old text: never the summary, which a client would send back.
      await asUser(dm)
      expect(await continuity(s, c)).toMatchObject({ sharedRecap: oldRecap, hasSummary: true })
      await journal(s, c, 2, '')
      expect((await continuity(s, c)).sharedRecap).toBe('')
      await asUser(bruna)
      expect(await last(s, c)).toMatchObject({ source: 'episode', recap: null })
      await asUser(dm)
      await refused(journal(s, c, 3, 'x'.repeat(2001)), /Invalid request/)
    })
  })

  describe('closing the session', () => {
    const secrets = { note: 'Quenby is a spy', scene: 'The drowned hall', reward: 'A cursed pearl' }
    beforeAll(async () => {
      c = await table(s, 'Closing time')
    })

    it('stores the summary in the episode, once, and the next one leaves it alone', async () => {
      await asUser(bruna)
      const session = await note(s, c, 'We crossed the marsh')
      await asUser(dm)
      await note(s, c, 'Quenby counted the coins', true)
      await journal(s, c, 0, null, secrets)
      const sent = {
        episode: 1,
        title: 'The marsh',
        summary: 'You crossed the marsh.',
        summary_revision: null,
      }
      const first = await close(s, c, session.id, sent)
      expect(first.chapter).toMatchObject({
        title: 'The marsh',
        summary: 'You crossed the marsh.',
        written: true,
        shared: true,
        writer: null,
      })
      const retry = await close(s, c, session.id, { ...sent, summary: 'Changed', episode: 9 })
      expect(retry).toEqual(first)
      const kept = await stored(s, first.chapter!.id, 'to_jsonb(chronicle_chapters)')

      await asUser(dm)
      const next = await note(s, c, 'A second night')
      const second = await close(s, c, next.id, {
        episode: 2,
        title: 'Night two',
        summary: 'It rained.',
      })
      expect(second.chapter!.id).not.toBe(first.chapter!.id)
      expect(await stored(s, first.chapter!.id, 'to_jsonb(chronicle_chapters)')).toBe(kept)

      for (const on of [true, false]) {
        await modules(s, c, on)
        await asUser(bruna)
        expect(await recap(s, c)).toBe('It rained.')
        const reads = [await last(s, c), await recap(s, c)]
        if (on)
          reads.push(
            JSON.stringify([
              await chronicles(s, c),
              await book(s, c),
              await chapterOf(s, c, first.chapter!.id),
              await scalar(`select ${s}.get_chronicle_session_notes($1, $2) result`, [
                c,
                first.chapter!.id,
              ]),
              await scalar(`select ${s}.get_chronicle_live($1) result`, [c]),
            ]),
          )
        expect(JSON.stringify(reads)).not.toMatch(/Quenby|drowned|pearl/)
      }
      await modules(s, c, true)
    })

    it('fills the chapter a Player started without a page, and keeps her words', async () => {
      await asUser(bruna)
      const cover = await picture(s, c, bruna)
      await asUser(bruna)
      const hers = await write(s, c, randomUUID(), null, {
        episode: 3,
        title: 'Hers',
        summary: 'Bruna told it.',
        cover_id: cover,
      })
      const session = await note(s, c, 'The bell rang')
      const news = () =>
        system(`select count(*)::int result from ${priv}.player_news where campaign_id = $1`, [c])
      const quiet = await news()
      await asUser(dm)
      const count = (await book(s, c)).chapters.length
      // The DM never saw her text, or saw an older one: nothing is written.
      await refused(close(s, c, session.id, { episode: 3, summary: 'Blind' }), /Stale revision/)
      await refused(
        close(s, c, session.id, {
          episode: 3,
          summary: 'Old',
          summary_revision: hers.revision - 1,
        }),
        /Stale revision/,
      )
      expect((await book(s, c)).chapters).toHaveLength(count)
      const { chapter, session: closed } = await close(s, c, session.id, {
        episode: 3,
        title: '',
        summary: '',
        summary_revision: hers.revision,
      })
      expect(chapter).toMatchObject({
        id: hers.id,
        title: 'Hers',
        summary: 'Bruna told it.',
        written: true,
        cover: { id: cover },
      })
      expect(closed.chapter_id).toBe(hers.id)
      expect(JSON.stringify((await chapterOf(s, c, hers.id)).body)).toContain('The bell rang')
      expect((await book(s, c)).chapters).toHaveLength(count)
      expect(await news()).toBe(quiet)
    })

    it('lets the DM correct her summary, with hers in the versions', async () => {
      await asUser(bruna)
      const hers = await tell(s, c, 4, 'Fourth', 'Her words.')
      const session = await note(s, c, 'Fog')
      await asUser(dm)
      await note(s, c, 'Only for me', true)
      const { chapter } = await close(s, c, session.id, {
        episode: 4,
        title: 'Fourth night',
        summary: 'The DM words.',
        summary_revision: hers.revision,
      })
      expect(chapter).toMatchObject({
        id: hers.id,
        title: 'Fourth night',
        summary: 'The DM words.',
      })
      expect(
        await system(
          `select string_agg(summary, '|' order by id) result from ${priv}.chronicle_chapter_versions where chapter_id = $1`,
          [hers.id],
        ),
      ).toBe('Her words.|The DM words.')
      expect(
        await system(`select body result from ${priv}.chronicle_dm_notes where chapter_id = $1`, [
          hers.id,
        ]),
      ).toBe('Only for me')
    })

    it('leaves a written chapter untouched and makes another', async () => {
      await asUser(bruna)
      const id = randomUUID()
      await create(s, c, id, 5, 'Written')
      await save(s, c, id, 1, {
        episode: 5,
        title: 'Written',
        summary: 'Hers.',
        body: doc('Page.'),
      })
      const kept = await stored(s, id, 'to_jsonb(chronicle_chapters)')
      await asUser(sael)
      const session = await note(s, c, 'Another night')
      await asUser(dm)
      await refused(
        close(s, c, session.id, { episode: 5, summary: 'x', summary_revision: 1 }),
        /Stale revision/,
      )
      const { chapter } = await close(s, c, session.id, { episode: 5, summary: 'Mine.' })
      expect(chapter!.id).not.toBe(id)
      expect(await stored(s, id, 'to_jsonb(chronicle_chapters)')).toBe(kept)
    })

    it('never fills the chapter of another session', async () => {
      await asUser(dm)
      const session = await scalar<{ session: { id: string } }>(
        `select ${s}.open_chronicle_session($1, $2) result`,
        [c, randomUUID()],
      )
      const one = await close(s, c, session.session.id, {
        episode: 6,
        summary: 'No notes that night.',
      })
      expect(one.chapter).toMatchObject({ written: false })
      const again = await note(s, c, 'More of episode six')
      const two = await close(s, c, again.id, { episode: 6 })
      expect(two.chapter!.id).not.toBe(one.chapter!.id)
      expect(await stored(s, one.chapter!.id, 'summary')).toBe('No notes that night.')
    })

    it('refuses new keys that are not valid', async () => {
      await asUser(dm)
      const session = await note(s, c, 'Checks')
      for (const bad of [
        { summary: 'x'.repeat(601) },
        { summary: 3 },
        { summary_revision: 'one' },
        { summary_revision: -1 },
        { share: 'yes' },
      ])
        await refused(close(s, c, session.id, { episode: 8, ...bad }), /Invalid request/)
      await asUser(otherDm)
      await refused(close(s, c, session.id, { episode: 8, summary: 'x' }), /Forbidden/)
    })

    it('with the module off shares only when the DM says so', async () => {
      const off = await table(s, 'Closed doors', false)
      await asUser(dm)
      const one = await note(s, off, 'Rain')
      expect(
        (await close(s, off, one.id, { episode: 1, summary: 'Unticked.', share: false })).chapter,
      ).toMatchObject({ summary: 'Unticked.', shared: false })
      await asUser(bruna)
      expect(await last(s, off)).toBeNull()
      await asUser(dm)
      const two = await note(s, off, 'Sun')
      await close(s, off, two.id, { episode: 2, title: 'Sun', summary: 'Ticked.', share: true })
      await asUser(bruna)
      expect(await last(s, off)).toMatchObject({ episode: 2, summary: 'Ticked.' })
      expect(await recap(s, off)).toBe('Ticked.')
      await asUser(dm)
      // Unticked on a retry: the session is closed, and the text is taken back all the same.
      const answer = await close(s, off, two.id, { episode: 2, summary: 'Ticked.', share: false })
      expect(answer.chapter).toMatchObject({ summary: 'Ticked.', shared: false })
      await asUser(bruna)
      expect(await last(s, off)).toBeNull()
      await asUser(dm)
      await write(s, off, answer.chapter!.id, answer.chapter!.revision, { share: true })
      const three = await note(s, off, 'Snow')
      await close(s, off, three.id, { episode: 3, summary: 'The traitor, for me.', share: false })
      await asUser(bruna)
      expect(await last(s, off)).toMatchObject({ episode: 2, summary: 'Ticked.' })
    })

    it('takes back a shared summary when the close sends none and share false', async () => {
      const off = await table(s, 'Second look', false)
      await asUser(dm)
      const made = await write(s, off, randomUUID(), null, {
        episode: 1,
        title: 'Open',
        summary: 'Open words.',
        share: true,
      })
      await asUser(bruna)
      expect(await last(s, off)).toMatchObject({ summary: 'Open words.' })
      await asUser(dm)
      const session = await note(s, off, 'Mist')
      const { chapter } = await close(s, off, session.id, {
        episode: 1,
        summary: '',
        summary_revision: made.revision,
        share: false,
      })
      expect(chapter).toMatchObject({ id: made.id, summary: 'Open words.', shared: false })
      await asUser(bruna)
      expect(await last(s, off)).toBeNull()
    })
  })

  describe("today's published client", () => {
    /** The two writes of the published close, in its order and with its payloads. */
    const closeAsToday = async (campaign: string, shared: string, body: string) => {
      await asUser(dm)
      const session = await note(s, campaign, body)
      const saved = oldContinuity.parse(await continuity(s, campaign))
      await scalar(
        `select ${s}.save_session_continuity(target_campaign => $1, expected_revision => $2, target_encounter => null,
           use_latest => false, private_note => 'Kept', next_scene => '', pending_reward => '',
           shared_recap => $3, request_id => $4) result`,
        [campaign, saved.revision, shared, randomUUID()],
      )
      const id = randomUUID()
      const answer = await close(
        s,
        campaign,
        session.id,
        {
          episode: session.episode,
          title: '',
          played_on: '2026-12-20',
          skip: [],
        },
        id,
      )
      const parsed = oldClosed.parse(answer)
      expect(parsed.chapter).toMatchObject({ id, summary: '', writer: { id: dm } })
      expect(answer.chapter!.shared).toBe(false)
      return parsed
    }

    it('closes over nine told episodes and Players read the recap it wrote', async () => {
      await asUser(dm)
      const live = await scalar<{ session: { id: string } }>(
        `select ${s}.get_chronicle_live($1) result`,
        [before.nine],
      )
      expect(live.session).not.toBeNull()
      expect(oldContinuity.parse(await continuity(s, before.nine)).sharedRecap).toBe(oldRecap)
      await asUser(bruna)
      expect(oldChronicle.parse(await chronicles(s, before.nine)).episodes).toHaveLength(9)
      const people = oldChronicle.parse(await chronicles(s, before.nine)).people
      expect(people.map((p) => p.name)).not.toContain('Veld the unseen')

      // The same text sent back is not a new recap.
      await closeAsToday(before.nine, oldRecap, 'The tenth night')
      await asUser(bruna)
      expect(await recap(s, before.nine)).toBe('What happened on night 9.')
      await closeAsToday(before.nine, 'You reached the lighthouse.', 'The eleventh night')
      await asUser(bruna)
      expect(await recap(s, before.nine)).toBe('You reached the lighthouse.')
      expect(await last(s, before.nine)).toMatchObject({ source: 'recap', recap: null })
      // The next told episode takes over, and the recap stays.
      await tell(s, before.nine, 12, 'Twelve', 'After the lighthouse.')
      expect(await last(s, before.nine)).toMatchObject({
        source: 'episode',
        episode: 12,
        recap: 'You reached the lighthouse.',
      })
    })

    it('fills the chapter a Player left, keeps her title, and reads the answer', async () => {
      const id = await table(s, 'Older phones')
      await asUser(bruna)
      const hers = await tell(s, id, 1, 'Her title', 'Her words.')
      const payload = { episode: 1, title: 'His title', played_on: '2026-12-20', skip: [] }
      const session = await note(s, id, 'Hail')
      await asUser(dm)
      const sent = randomUUID()
      const first = await close(s, id, session.id, payload, sent)
      const parsed = oldClosed.parse(first)
      expect(parsed.session.chapter_id).toBe(hers.id)
      expect(parsed.chapter).toMatchObject({
        id: hers.id,
        title: 'Her title',
        summary: 'Her words.',
        writer: { id: dm },
      })
      expect(oldClosed.parse(await close(s, id, session.id, payload, sent))).toEqual(parsed)

      // Without a title of hers, his is used.
      await asUser(bruna)
      const untitled = await tell(s, id, 2, '', 'No title yet.')
      const second = await note(s, id, 'Sleet')
      await asUser(dm)
      expect(
        oldClosed.parse(await close(s, id, second.id, { ...payload, episode: 2 }, sent)).chapter,
      ).toMatchObject({ id: untitled.id, title: 'His title', summary: 'No title yet.' })
    })

    it('makes its own chapter while a Player holds the pen, and leaves hers alone', async () => {
      const id = await table(s, 'Still writing')
      await asUser(bruna)
      const hers = randomUUID()
      await create(s, id, hers, 1, 'Her title')
      const kept = await stored(s, hers, 'to_jsonb(chronicle_chapters)')
      await asUser(sael)
      const session = await note(s, id, 'Thunder')
      await asUser(dm)
      const sent = randomUUID()
      const answer = oldClosed.parse(
        await close(
          s,
          id,
          session.id,
          { episode: 1, title: 'His title', played_on: '2026-12-20', skip: [] },
          sent,
        ),
      )
      expect(answer.chapter).toMatchObject({ id: sent, title: 'His title', summary: '' })
      expect(answer.session.chapter_id).toBe(sent)
      expect(await stored(s, hers, 'to_jsonb(chronicle_chapters)')).toBe(kept)
      await asUser(bruna)
      expect(await save(s, id, hers, 1, { episode: 1, title: 'Her title' })).toMatchObject({
        revision: 2,
      })

      // Once her pen is idle the close fills it, and a title she never sent him is a conflict.
      await create(s, id, randomUUID(), 2, 'Her second')
      await asSystem()
      await db.query(
        `update ${s}.chronicle_chapters set writer_seen_at = now() - interval '3 minutes' where campaign_id = $1`,
        [id],
      )
      await asUser(sael)
      const next = await note(s, id, 'Lightning')
      await asUser(dm)
      await refused(
        close(s, id, next.id, { episode: 2, title: 'His second', summary: '' }),
        /Stale revision/,
      )
      const seen = await close(s, id, next.id, {
        episode: 2,
        title: 'His second',
        summary: '',
        summary_revision: 1,
      })
      expect(seen.chapter).toMatchObject({ title: 'His second', summary: '', written: true })
      expect((await book(s, id)).chapters.filter((x) => x.episode === 2)).toHaveLength(1)
    })

    it('with the module off shares its recap and nothing of the private chronicle', async () => {
      await asUser(bruna)
      expect(await recap(s, before.quiet)).toBe('')
      expect(await last(s, before.quiet)).toBeNull()
      await closeAsToday(before.quiet, '', 'The ghost laughed')
      await asUser(bruna)
      expect(await recap(s, before.quiet)).toBe('')
      await closeAsToday(before.quiet, 'You met the mayor.', 'The ghost bowed')
      await asUser(bruna)
      expect(await recap(s, before.quiet)).toBe('You met the mayor.')
      expect(JSON.stringify(await last(s, before.quiet))).not.toMatch(/ghost|DM knows|Kept/)
    })
  })

  it('marks written on every path that writes a body', async () => {
    c = await table(s, 'Pages')
    await asUser(bruna)
    const made = await tell(s, c, 1, 'One', 'Told.')
    expect(await written(made.id)).toBe('false')
    await asUser(bruna)
    await pen(s, c, made.id, 'take')
    await save(s, c, made.id, 2, { episode: 1, title: 'One', summary: 'Told.', body: doc('Page') })
    expect(await written(made.id)).toBe('true')
    await asUser(bruna)
    const versions = await scalar<{ id: number }[]>(
      `select ${s}.list_chronicle_chapter_versions($1, $2) result`,
      [c, made.id],
    )
    expect(versions.length).toBeGreaterThan(0)
    await save(s, c, made.id, 3, { episode: 1, title: 'One', summary: 'Told.', body: doc('') })
    expect(await written(made.id)).toBe('false')
    await asUser(bruna)
    // The Libro keeps its tab once it has had a page.
    expect((await shelf(s, c)).places).toEqual(['book'])
  })
})

describe('a PRE refresh after the migrations', () => {
  it('copies places, marks and summaries, moves no signal and keeps the rules', async () => {
    const id = await table('public', 'Copied', false)
    await asUser(dm)
    const secret = await tell('public', id, 2, 'Hidden', 'The duke did it.')
    const open = await write('public', id, randomUUID(), null, {
      episode: 1,
      title: 'Open',
      summary: 'You slept at the inn.',
      share: true,
    })
    await place('public', id, 'album')
    await asSystem()
    await db.exec(
      withExposureSql(
        etlCommand(['--apply', '--replace-pre']).query,
        readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
      ),
    )
    const same = async (columns: string, from: string, to: string) => {
      await asSystem()
      const read = async (name: string) =>
        (await db.query(`select ${columns} from ${name} order by 1, 2`)).rows
      const rows = await read(from)
      expect(rows.length).toBeGreaterThan(0)
      expect(await read(to)).toEqual(rows)
    }
    await same(
      'campaign_id, place, origin, created_at',
      'private.chronicle_places',
      'pre_private.chronicle_places',
    )
    await same('*', 'public.chronicle_chapters', 'pre.chronicle_chapters')
    await same('*', 'public.chronicle_signals', 'pre.chronicle_signals')
    await same(
      'campaign_id, recap, saved_at',
      'private.session_publications',
      'pre_private.session_publications',
    )

    await asUser(bruna)
    expect(await last('pre', id)).toEqual(await last('public', id))
    expect(await last('pre', id)).toMatchObject({ summary: 'You slept at the inn.' })
    await asUser(dm)
    await write('pre', id, open.id, open.revision, { summary: 'For me.' })
    await modules('pre', id, true)
    await asUser(bruna)
    await person('pre', id, 'Olmo')
    expect((await shelf('pre', id)).places).toEqual(['album', 'cast'])
    expect(await last('pre', id)).toMatchObject({ chapter_id: secret.id })
    await modules('pre', id, false)
    await asUser(bruna)
    expect(await last('pre', id)).toBeNull()
    expect(await last('public', id)).toMatchObject({ summary: 'You slept at the inn.' })
    expect(
      await system(
        `select count(*)::int result from public.chronicle_people where campaign_id = $1`,
        [id],
      ),
    ).toBe(0)
  })
})
