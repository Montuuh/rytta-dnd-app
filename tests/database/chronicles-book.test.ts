import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-216: Crónicas Libro. Chapters and parts in one running order, bodies checked against the
// allowed nodes, one writer per chapter, versions with restore, and the book's own signal.
const db = new PGlite()
type Json = Record<string, unknown>
type Author = { id: string; name: string | null } | null
type Chapter = Json & {
  id: string
  revision: number
  position: number
  episode: number | null
  writer: Author
  request: { by: Author; at: string } | null
  authors: Author[]
  cover: Json | null
}
type Book = {
  dm: boolean
  order_revision: number
  parts: (Json & { id: string; title: string; position: number; revision: number })[]
  chapters: Chapter[]
}
type Version = Json & { id: number; action: string; restored_from: number | null }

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
async function setModules(c: string, dm: string, modules: string[]) {
  await asUser(dm)
  await db.query('select public.set_campaign_modules($1, $2)', [c, modules])
}

let dmA: string, playerA: string, playerA2: string, dmB: string, outsider: string, inactive: string
let campaignA: string, campaignB: string

const book = (c = campaignA) => scalar<Book>('select public.get_chronicle_book($1) result', [c])
const chapter = (id: string, c = campaignA) =>
  scalar<Chapter & { body: Json; pictures: Json[]; now: string }>(
    'select public.get_chronicle_chapter($1, $2) result',
    [c, id],
  )
const create = (id: string, payload: Json = {}, c = campaignA) =>
  scalar<Chapter>('select public.create_chronicle_chapter($1, $2, $3) result', [
    c,
    id,
    JSON.stringify({ episode: null, played_on: null, title: '', ...payload }),
  ])
const doc = (...content: Json[]) => ({ type: 'doc', content })
const para = (text: string, extra: Json = {}) => ({
  type: 'paragraph',
  attrs: { id: `p-${randomUUID().slice(0, 8)}` },
  content: [{ type: 'text', text }],
  ...extra,
})
const save = (id: string, revision: number | null, payload: Json = {}, c = campaignA) =>
  scalar<Chapter>('select public.save_chronicle_chapter($1, $2, $3, $4) result', [
    c,
    id,
    revision,
    JSON.stringify({
      episode: null,
      title: 'A title',
      summary: '',
      cover_id: null,
      body: doc(para('Once upon a time.')),
      ...payload,
    }),
  ])
const pen = (id: string, action: string, c = campaignA) =>
  scalar<Chapter>('select public.set_chronicle_pen($1, $2, $3) result', [c, id, action])
const versions = (id: string, c = campaignA) =>
  scalar<Version[]>('select public.list_chronicle_chapter_versions($1, $2) result', [c, id])
const version = (id: string, v: number, c = campaignA) =>
  scalar<Version & { body: Json; pictures: Json[] }>(
    'select public.get_chronicle_chapter_version($1, $2, $3) result',
    [c, id, v],
  )
const restore = (id: string, v: number, revision: number, c = campaignA) =>
  scalar<Chapter>('select public.restore_chronicle_chapter_version($1, $2, $3, $4) result', [
    c,
    id,
    v,
    revision,
  ])
const part = (id: string, revision: number | null, payload: Json, c = campaignA) =>
  scalar<Json & { id: string; revision: number }>(
    'select public.save_chronicle_part($1, $2, $3, $4) result',
    [c, id, revision, JSON.stringify(payload)],
  )
const order = (revision: number, ids: string[], c = campaignA) =>
  scalar<Book>('select public.order_chronicle_book($1, $2, $3) result', [
    c,
    revision,
    JSON.stringify(ids),
  ])
const person = (id: string, payload: Json = {}, c = campaignA) =>
  scalar<Json & { revision: number }>(
    'select public.save_chronicle_person($1, $2, null, $3) result',
    [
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
        ...payload,
      }),
    ],
  )
async function insertPicture(dmOnly: boolean, c = campaignA) {
  const id = randomUUID()
  await asSystem()
  await db.query(
    `insert into public.chronicle_pictures (id, campaign_id, width, height, bytes, full_path, thumb_path, dm_only)
     values ($1, $2, 10, 10, 100, $3, $4, $5)`,
    [id, c, `public/${c}/${id}/full.webp`, `public/${c}/${id}/thumb.webp`, dmOnly],
  )
  return id
}
const signals = async (c = campaignA) => {
  await asSystem()
  return (
    (
      await db.query<{ revision: number; book_revision: number }>(
        'select revision::int, book_revision::int from public.chronicle_signals where campaign_id = $1',
        [c],
      )
    ).rows[0] ?? { revision: 0, book_revision: 0 }
  )
}
const idle = async (id: string, minutes = 3) => {
  await asSystem()
  await db.query(
    `update public.chronicle_chapters set writer_seen_at = now() - make_interval(mins => $2),
       requested_at = case when requested_at is null then null else now() - make_interval(mins => $2) end
     where id = $1`,
    [id, minutes],
  )
}

const andy = randomUUID()
const spy = randomUUID()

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
  inactive = await user('inactive')
  campaignA = await campaign(dmA, 'Eryndor')
  campaignB = await campaign(dmB, 'Winter Keep')
  await join(campaignA, dmA, playerA)
  await join(campaignA, dmA, playerA2)
  await setModules(campaignA, dmA, ['chronicles'])
  await asSystem()
  await db.query(
    "insert into public.campaign_members (campaign_id, user_id, role, active) values ($1, $2, 'player', false)",
    [campaignA, inactive],
  )
  await asUser(dmA)
  await person(andy, { name: 'Andy' })
  await person(spy, { name: 'The spy', dm_only: true })
}, 180000)
afterAll(() => db.close())

describe('chronicles book (RYT-216)', () => {
  it('keeps the book tables closed to clients and anon out of every function', async () => {
    await asUser(dmA)
    for (const table of [
      'public.chronicle_chapters',
      'public.chronicle_book_parts',
      'private.chronicle_chapter_versions',
      'private.chronicle_chapter_authors',
      'private.chronicle_book_state',
    ])
      await refused(`select * from ${table}`)
    await refused("select private.chronicle_book_body('{}')")
    await refused('select private.chronicle_book_signal($1)', [campaignA])
    await asAnon()
    const id = randomUUID()
    await refused('select public.get_chronicle_book($1)', [campaignA])
    await refused('select public.get_chronicle_chapter($1, $2)', [campaignA, id])
    await refused("select public.create_chronicle_chapter($1, $2, '{}')", [campaignA, id])
    await refused("select public.save_chronicle_chapter($1, $2, 1, '{}')", [campaignA, id])
    await refused("select public.set_chronicle_pen($1, $2, 'take')", [campaignA, id])
    await refused("select public.save_chronicle_part($1, $2, null, '{}')", [campaignA, id])
    await refused('select public.delete_chronicle_part($1, $2, 1)', [campaignA, id])
    await refused('select public.delete_chronicle_chapter($1, $2, 1)', [campaignA, id])
    await refused("select public.order_chronicle_book($1, 1, '[]')", [campaignA])
    await refused('select public.list_chronicle_chapter_versions($1, $2)', [campaignA, id])
    await refused('select public.get_chronicle_chapter_version($1, $2, 1)', [campaignA, id])
    await refused('select public.restore_chronicle_chapter_version($1, $2, 1, 1)', [campaignA, id])
  })

  it('refuses outsiders and the DM of another campaign everywhere', async () => {
    await asUser(dmA)
    const id = randomUUID()
    const made = await create(id, { title: 'Prologue' })
    await save(id, made.revision)
    const partId = randomUUID()
    const made2 = await part(partId, null, { title: 'Book one' })
    const shown = await book()
    for (const who of [outsider, inactive, dmB]) {
      await asUser(who)
      await refused('select public.get_chronicle_book($1)', [campaignA])
      await refused('select public.get_chronicle_chapter($1, $2)', [campaignA, id])
      await refused("select public.create_chronicle_chapter($1, $2, '{}')", [
        campaignA,
        randomUUID(),
      ])
      await refused('select public.save_chronicle_chapter($1, $2, 2, $3)', [
        campaignA,
        id,
        JSON.stringify({ title: 'x', summary: '', episode: null, cover_id: null, body: doc() }),
      ])
      for (const action of ['take', 'request', 'release', 'keep'])
        await refused('select public.set_chronicle_pen($1, $2, $3)', [campaignA, id, action])
      await refused('select public.save_chronicle_part($1, $2, 1, \'{"title": "Mine"}\')', [
        campaignA,
        partId,
      ])
      await refused('select public.delete_chronicle_part($1, $2, $3)', [
        campaignA,
        partId,
        made2.revision,
      ])
      await refused('select public.delete_chronicle_chapter($1, $2, 2)', [campaignA, id])
      await refused('select public.order_chronicle_book($1, $2, $3)', [
        campaignA,
        shown.order_revision,
        JSON.stringify([partId, id]),
      ])
      await refused('select public.list_chronicle_chapter_versions($1, $2)', [campaignA, id])
      await refused('select public.get_chronicle_chapter_version($1, $2, 1)', [campaignA, id])
      await refused('select public.restore_chronicle_chapter_version($1, $2, 1, 2)', [
        campaignA,
        id,
      ])
    }
    // Through their own campaign, the DM of campaign B reaches nothing of campaign A.
    await setModules(campaignB, dmB, ['chronicles'])
    await asUser(dmB)
    await expect(chapter(id, campaignB)).rejects.toThrow(/Unavailable/)
    await expect(pen(id, 'take', campaignB)).rejects.toThrow(/Unavailable/)
    await expect(save(id, 2, {}, campaignB)).rejects.toThrow(/Unavailable/)
    await expect(versions(id, campaignB)).rejects.toThrow(/Unavailable/)
    await expect(version(id, 1, campaignB)).rejects.toThrow(/Unavailable/)
    await expect(restore(id, 1, 2, campaignB)).rejects.toThrow(/Unavailable/)
    await expect(create(id, { title: 'Prologue' }, campaignB)).rejects.toThrow(/Invalid request/)
    await expect(order(1, [partId, id], campaignB)).rejects.toThrow(/Invalid request/)
    expect(
      await scalar('select public.delete_chronicle_chapter($1, $2, 2) result', [campaignB, id]),
    ).toMatchObject({ deleted: true })
    await asUser(dmA)
    expect((await book()).chapters.map((c) => c.id)).toContain(id)
  })

  it('creates a chapter with its episode, idempotently, holding the pen', async () => {
    await asUser(playerA)
    const id = randomUUID()
    const made = await create(id, { episode: 7, played_on: '2026-12-04', title: '' })
    expect(made.writer?.id).toBe(playerA)
    expect(made.episode).toBe(7)
    expect((await create(id, { episode: 7, played_on: '2026-12-04', title: '' })).id).toBe(id)
    await expect(create(id, { episode: 8 })).rejects.toThrow(/Stale revision/)
    const cast = await scalar<{ episodes: { number: number; played_on: string }[] }>(
      'select public.get_chronicles($1) result',
      [campaignA],
    )
    expect(cast.episodes.find((e) => e.number === 7)?.played_on).toBe('2026-12-04')
    // A second chapter on the same episode does not create it twice.
    await create(randomUUID(), { episode: 7, played_on: '2026-12-05' })
    const again = await scalar<{ episodes: { number: number }[] }>(
      'select public.get_chronicles($1) result',
      [campaignA],
    )
    expect(again.episodes.filter((e) => e.number === 7)).toHaveLength(1)
  })

  it('lets one writer save while others read, ask for the pen and take it when idle', async () => {
    await asUser(playerA)
    const id = randomUUID()
    const made = await create(id, { title: 'The ford' })
    const saved = await save(id, made.revision, {
      title: 'The ford',
      body: doc(para('We crossed.')),
    })
    expect(saved.revision).toBe(2)
    await expect(save(id, made.revision)).rejects.toThrow(/Stale revision/)

    // A second writer reads live, but cannot save nor take the pen.
    await asUser(playerA2)
    const read = await chapter(id)
    expect(read.writer?.id).toBe(playerA)
    expect(JSON.stringify(read.body)).toContain('We crossed.')
    await expect(save(id, saved.revision)).rejects.toThrow(/Pen taken/)
    await expect(pen(id, 'take')).rejects.toThrow(/Pen taken/)
    await expect(pen(id, 'release')).rejects.toThrow(/Pen taken/)
    const asked = await pen(id, 'request')
    expect(asked.writer?.id).toBe(playerA)
    expect(asked.request?.by?.id).toBe(playerA2)

    // The writer keeps it: the request goes.
    await asUser(playerA)
    expect((await pen(id, 'keep')).request).toBeNull()

    // Asked again, and two minutes without an answer: the pen passes.
    await asUser(playerA2)
    await pen(id, 'request')
    await expect(pen(id, 'take')).rejects.toThrow(/Pen taken/)
    await asSystem()
    await db.query(
      "update public.chronicle_chapters set requested_at = now() - interval '3 minutes' where id = $1",
      [id],
    )
    await asUser(playerA2)
    expect((await pen(id, 'take')).writer?.id).toBe(playerA2)
    await asUser(playerA)
    await expect(save(id, saved.revision)).rejects.toThrow(/Pen taken/)

    // Released with a pending request, the pen goes to whoever asked.
    await pen(id, 'request')
    await asUser(playerA2)
    const given = await pen(id, 'release')
    expect(given.writer?.id).toBe(playerA)
    expect(given.request).toBeNull()

    // An idle writer loses it to the first who asks.
    await idle(id)
    await asUser(dmA)
    expect((await pen(id, 'request')).writer?.id).toBe(dmA)
    expect((await pen(id, 'release')).writer).toBeNull()
  })

  it('refuses a body with an unknown node, attribute or mark and accepts the book’s nodes', async () => {
    const picture = await insertPicture(false)
    const second = await insertPicture(false)
    await asUser(playerA)
    const id = randomUUID()
    let revision = (await create(id)).revision
    const good = doc(
      {
        type: 'heading',
        attrs: { id: 'h-000001', level: 2 },
        content: [{ type: 'text', text: 'Dawn' }],
      },
      {
        type: 'paragraph',
        attrs: { id: 'p-000001' },
        content: [
          { type: 'text', text: 'Bold ', marks: [{ type: 'bold' }, { type: 'italic' }] },
          { type: 'mention', attrs: { id: andy } },
          { type: 'hardBreak' },
          { type: 'text', text: '<script>alert(1)</script>' },
        ],
      },
      { type: 'paragraph', attrs: { id: null } },
      { type: 'blockquote', attrs: { id: 'q-000001' }, content: [para('Said someone.')] },
      {
        type: 'bulletList',
        attrs: { id: 'l-000001' },
        content: [
          {
            type: 'listItem',
            content: [
              para('One'),
              {
                type: 'orderedList',
                attrs: { id: null, start: 1, type: null },
                content: [{ type: 'listItem', content: [para('Nested')] }],
              },
            ],
          },
        ],
      },
      { type: 'asterism', attrs: { id: 's-000001' } },
      {
        type: 'picture',
        attrs: {
          id: 'f-000001',
          layout: 'beside',
          pictures: [picture],
          caption: 'At the ford',
          side: 'end',
        },
      },
      {
        type: 'picture',
        attrs: {
          id: 'f-000002',
          layout: 'gallery',
          pictures: [picture, second],
          caption: null,
          side: null,
        },
      },
    )
    revision = (await save(id, revision, { body: good })).revision
    const stored = await chapter(id)
    expect(JSON.stringify(stored.body)).toContain('<script>alert(1)</script>')
    expect(stored.pictures.map((p) => p.id).sort()).toEqual([picture, second].sort())

    const bad: [string, Json][] = [
      ['an unknown node', doc({ type: 'iframe', attrs: { src: 'https://x' } })],
      ['raw html', doc({ type: 'html', content: [{ type: 'text', text: '<b>x</b>' }] })],
      ['an unknown key', doc({ ...para('x'), html: '<b>x</b>' })],
      ['an unknown attribute', doc(para('x', { attrs: { id: 'p-000009', style: 'color:red' } }))],
      [
        'an unknown mark',
        doc({
          type: 'paragraph',
          content: [
            { type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:x' } }] },
          ],
        }),
      ],
      [
        'a repeated mark',
        doc({
          type: 'paragraph',
          content: [{ type: 'text', text: 'x', marks: [{ type: 'bold' }, { type: 'bold' }] }],
        }),
      ],
      ['heading level 1', doc({ type: 'heading', attrs: { level: 1 }, content: [] })],
      ['a block inside a paragraph', doc({ type: 'paragraph', content: [para('x')] })],
      ['text at the top', doc({ type: 'text', text: 'x' })],
      ['an empty text', doc({ type: 'paragraph', content: [{ type: 'text', text: '' }] })],
      ['a bad block id', doc(para('x', { attrs: { id: '<b>' } }))],
      [
        'a gallery of one',
        doc({ type: 'picture', attrs: { layout: 'gallery', pictures: [picture] } }),
      ],
      ['a layout', doc({ type: 'picture', attrs: { layout: 'float', pictures: [picture] } })],
      [
        'a picture that is not an id',
        doc({ type: 'picture', attrs: { layout: 'full', pictures: ['x'] } }),
      ],
      [
        'a mention that is not an id',
        doc({ type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'x', label: 'X' } }] }),
      ],
      [
        'a list item without a paragraph',
        doc({ type: 'bulletList', content: [{ type: 'listItem', content: [] }] }),
      ],
      ['a doc that is not a doc', { type: 'paragraph' }],
      ['too large', doc(...Array.from({ length: 20 }, () => para('x'.repeat(16000))))],
    ]
    for (const [label, body] of bad)
      await expect(save(id, revision, { body }), label).rejects.toThrow(/Invalid request/)
    let deep: Json = para('deep')
    for (let i = 0; i < 8; i++)
      deep = { type: 'bulletList', content: [{ type: 'listItem', content: [para('x'), deep] }] }
    await expect(save(id, revision, { body: doc(deep) })).rejects.toThrow(/Invalid request/)
    await expect(save(id, revision, { title: 'x'.repeat(161) })).rejects.toThrow(/Invalid request/)
    await expect(save(id, revision, { summary: 'x'.repeat(601) })).rejects.toThrow(
      /Invalid request/,
    )
  })

  it('keeps DM-only people and pictures out of new mentions and of a Player’s pictures', async () => {
    const hidden = await insertPicture(true)
    const shown = await insertPicture(false)
    const elsewhere = await insertPicture(false, campaignB)
    await asUser(dmA)
    const id = randomUUID()
    let revision = (await create(id)).revision
    const mention = (who: string) =>
      doc({ type: 'paragraph', content: [{ type: 'mention', attrs: { id: who } }] })
    const pic = (which: string) => ({
      type: 'picture',
      attrs: { layout: 'full', pictures: [which] },
    })
    await asUser(dmA)
    for (const body of [mention(spy), mention(randomUUID()), doc(pic(hidden)), doc(pic(elsewhere))])
      await expect(save(id, revision, { body })).rejects.toThrow(/Invalid request/)
    await expect(save(id, revision, { cover_id: hidden })).rejects.toThrow(/Invalid request/)

    // Mentioned and shown while visible, then hidden by the DM: kept on the next save.
    revision = (await save(id, revision, { body: doc(pic(shown), para('Andy')), cover_id: shown }))
      .revision
    const later = randomUUID()
    await person(later, { name: 'Later' })
    revision = (
      await save(id, revision, {
        body: doc(pic(shown), {
          type: 'paragraph',
          content: [{ type: 'mention', attrs: { id: later } }],
        }),
        cover_id: shown,
      })
    ).revision
    await asSystem()
    await db.query('update public.chronicle_pictures set dm_only = true where id = $1', [shown])
    await db.query('update public.chronicle_people set dm_only = true where id = $1', [later])
    await asUser(dmA)
    revision = (
      await save(id, revision, {
        body: doc(pic(shown), {
          type: 'paragraph',
          content: [
            { type: 'mention', attrs: { id: later } },
            { type: 'text', text: ' rode on.' },
          ],
        }),
        cover_id: shown,
      })
    ).revision
    expect((await chapter(id)).pictures.map((p) => p.id)).toEqual([shown])
    await pen(id, 'release')

    await asUser(playerA)
    const read = await chapter(id)
    expect(read.pictures).toEqual([])
    expect(read.cover).toBeNull()
    expect(JSON.stringify((await book()).chapters.find((c) => c.id === id))).not.toContain(shown)
    expect((await version(id, (await versions(id))[0]!.id)).pictures).toEqual([])
  })

  it('groups a writer’s saves into versions, restores yesterday’s and logs the restore', async () => {
    await asUser(playerA)
    const id = randomUUID()
    let revision = (await create(id, { title: 'Ch' })).revision
    revision = (await save(id, revision, { body: doc(para('Yesterday.')) })).revision
    revision = (await save(id, revision, { body: doc(para('Yesterday, longer.')) })).revision
    expect(await versions(id)).toHaveLength(1)
    await asSystem()
    await db.query(
      `update private.chronicle_chapter_versions set created_at = now() - interval '1 day',
         updated_at = now() - interval '1 day' where chapter_id = $1`,
      [id],
    )
    await asUser(playerA)
    await pen(id, 'release')

    await asUser(playerA2)
    await pen(id, 'take')
    revision = (await save(id, revision, { body: doc(para('Today, rewritten.')) })).revision
    const list = await versions(id)
    expect(list.map((v) => v.id)).toEqual([2, 1])
    expect(list[0]!.author).toMatchObject({ id: playerA2 })
    expect(JSON.stringify((await version(id, 1)).body)).toContain('Yesterday, longer.')

    // Another member restores while the writer writes: refused; once released, it lands.
    await asUser(dmA)
    await expect(restore(id, 1, revision)).rejects.toThrow(/Pen taken/)
    await asUser(playerA2)
    await pen(id, 'release')
    await asUser(dmA)
    await expect(restore(id, 1, revision - 1)).rejects.toThrow(/Stale revision/)
    const back = await restore(id, 1, revision)
    expect(back.revision).toBe(revision + 1)
    expect(back.writer).toBeNull()
    expect(JSON.stringify((await chapter(id)).body)).toContain('Yesterday, longer.')
    const after = await versions(id)
    expect(after[0]).toMatchObject({ id: 3, action: 'restore', restored_from: 1 })
    // Undo is restoring the version before.
    await restore(id, 2, back.revision)
    expect(JSON.stringify((await chapter(id)).body)).toContain('Today, rewritten.')
    expect((await book()).chapters.find((c) => c.id === id)?.authors.map((a) => a?.id)).toEqual([
      playerA,
      playerA2,
      dmA,
    ])
  })

  it('lets the DM take any pen, keeps an earlier request standing and signals only real changes', async () => {
    await asUser(playerA)
    const id = randomUUID()
    const made = await create(id)
    await save(id, made.revision)
    await asUser(playerA2)
    expect((await pen(id, 'request')).request?.by?.id).toBe(playerA2)
    // A third member's request does not replace a fresh one.
    await asUser(dmA)
    const before = await signals()
    await asUser(dmA)
    expect((await pen(id, 'request')).request?.by?.id).toBe(playerA2)
    expect((await signals()).book_revision).toBe(before.book_revision)
    // Keeping the pen clears the request without counting as activity.
    await asUser(playerA)
    await pen(id, 'keep')
    await pen(id, 'take')
    await asSystem()
    const seen = await scalar<string>(
      'select writer_seen_at::text result from public.chronicle_chapters where id = $1',
      [id],
    )
    await asUser(playerA)
    await pen(id, 'keep')
    await asSystem()
    expect(
      await scalar<string>(
        'select writer_seen_at::text result from public.chronicle_chapters where id = $1',
        [id],
      ),
    ).toBe(seen)
    // The DM takes the pen from a writer who keeps it.
    await asUser(dmA)
    expect((await pen(id, 'take')).writer?.id).toBe(dmA)
    await pen(id, 'release')
  })

  it('refuses a Player’s new hidden mention, picture or cover, and a restore that would bring one back', async () => {
    const hidden = await insertPicture(true)
    const later = await insertPicture(false)
    await asUser(dmA)
    const secret = randomUUID()
    await person(secret, { name: 'Secret', dm_only: true })
    const soon = randomUUID()
    await person(soon, { name: 'Soon hidden' })
    await asUser(playerA)
    const id = randomUUID()
    let revision = (await create(id)).revision
    for (const payload of [
      { body: doc({ type: 'paragraph', content: [{ type: 'mention', attrs: { id: secret } }] }) },
      { body: doc({ type: 'picture', attrs: { layout: 'full', pictures: [hidden] } }) },
      { cover_id: hidden },
    ])
      await expect(save(id, revision, payload)).rejects.toThrow(/Invalid request/)
    // Version 1 names someone and shows a picture; version 2 drops them; then the DM hides both.
    revision = (
      await save(id, revision, {
        body: doc(
          { type: 'paragraph', content: [{ type: 'mention', attrs: { id: soon } }] },
          { type: 'picture', attrs: { layout: 'full', pictures: [later] } },
        ),
      })
    ).revision
    await pen(id, 'release')
    await asUser(playerA2)
    await pen(id, 'take')
    revision = (await save(id, revision, { body: doc(para('Plain.')) })).revision
    await pen(id, 'release')
    await asSystem()
    await db.query('update public.chronicle_pictures set dm_only = true where id = $1', [later])
    await db.query('update public.chronicle_people set dm_only = true where id = $1', [soon])
    await asUser(playerA)
    await expect(restore(id, 1, revision)).rejects.toThrow(/Invalid request/)
    expect(JSON.stringify((await chapter(id)).body)).toContain('Plain.')
  })

  it('keeps a cover the writer cannot see when they save without one', async () => {
    // The book only takes pictures the table sees; the DM hides this one later.
    const hidden = await insertPicture(false)
    await asUser(dmA)
    const id = randomUUID()
    let revision = (await create(id)).revision
    revision = (await save(id, revision, { cover_id: hidden })).revision
    await pen(id, 'release')
    await asSystem()
    await db.query('update public.chronicle_pictures set dm_only = true where id = $1', [hidden])
    await asUser(playerA)
    await pen(id, 'take')
    const seen = await save(id, revision, { cover_id: null, title: 'Player edit' })
    expect(seen.cover).toBeNull()
    await asSystem()
    const stored = await db.query<{ cover_id: string | null }>(
      'select cover_id from public.chronicle_chapters where id = $1',
      [id],
    )
    expect(stored.rows[0]?.cover_id).toBe(hidden)
  })

  it('keeps the first version and one per day when a chapter is rewritten many times', async () => {
    await asUser(playerA)
    const id = randomUUID()
    let revision = (await create(id)).revision
    revision = (await save(id, revision, { body: doc(para('Day one.')) })).revision
    await asSystem()
    await db.query(
      "update private.chronicle_chapter_versions set created_at = now() - interval '2 days' where chapter_id = $1",
      [id],
    )
    await asUser(playerA)
    revision = (await save(id, revision, { body: doc(para('Day two.')) })).revision
    await asSystem()
    await db.query(
      "update private.chronicle_chapter_versions set created_at = now() - interval '1 day' where chapter_id = $1 and id = 2",
      [id],
    )
    // Forty turns of churn today: each take starts a new version.
    for (let i = 0; i < 40; i++) {
      await asUser(i % 2 ? playerA : playerA2)
      await pen(id, 'take').catch(async () => {
        await idle(id)
        await asUser(i % 2 ? playerA : playerA2)
        await pen(id, 'take')
      })
      revision = (await save(id, revision, { body: doc(para(i % 2 ? '' + i : 'x')) })).revision
      await pen(id, 'release')
    }
    const kept = (await versions(id)).map((v) => v.id)
    expect(kept).toContain(1)
    expect(kept).toContain(2)
    expect(kept.length).toBeLessThanOrEqual(33)
    expect(JSON.stringify((await version(id, 1)).body)).toContain('Day one.')
    expect(JSON.stringify((await version(id, 2)).body)).toContain('Day two.')
  })

  it('refuses a save over the book’s size cap', async () => {
    await asUser(playerA)
    const id = randomUUID()
    const made = await create(id)
    const other = randomUUID()
    await create(other)
    await asSystem()
    await db.query('update public.chronicle_chapters set stored_bytes = $2 where id = $1', [
      other,
      30 * 1048576,
    ])
    await asUser(playerA)
    await expect(save(id, made.revision)).rejects.toThrow(/Quota exceeded/)
    // A full book can still be shortened: a save that does not grow the chapter passes.
    const big = await create(randomUUID())
    await asSystem()
    await db.query(
      `update public.chronicle_chapters set body = $2, stored_bytes = 1000000 where id = $1`,
      [big.id, JSON.stringify(doc(para('x'.repeat(5000))))],
    )
    await asUser(playerA)
    expect((await save(big.id, big.revision, { body: doc(para('Short.')) })).revision).toBe(2)
    await asSystem()
    await db.query('update public.chronicle_chapters set stored_bytes = 0 where id = $1', [other])
    await asUser(playerA)
    expect((await save(id, made.revision)).revision).toBe(2)
  })

  it('orders parts and chapters together, refuses a stale or partial order and deletes a part', async () => {
    await setModules(campaignB, dmB, ['chronicles'])
    await asUser(dmB)
    const one = randomUUID()
    const two = randomUUID()
    const three = randomUUID()
    for (const id of [one, two, three]) await create(id, {}, campaignB)
    const first = randomUUID()
    await part(first, null, { title: 'Part one', before: one }, campaignB)
    const second = randomUUID()
    const made = await part(second, null, { title: 'Part two', before: three }, campaignB)
    const ids = (b: Book) =>
      [...b.parts, ...b.chapters].sort((x, y) => x.position - y.position).map((x) => x.id)
    let shown = await book(campaignB)
    expect(ids(shown)).toEqual([first, one, two, second, three])
    expect(await part(second, null, { title: 'Part two' }, campaignB)).toMatchObject({ id: second })
    await expect(part(second, null, { title: 'Other' }, campaignB)).rejects.toThrow(/Stale/)
    await part(second, made.revision, { title: 'The road' }, campaignB)

    await asUser(dmA)
    await join(campaignB, dmB, playerA)
    await asUser(playerA)
    shown = await order(shown.order_revision, [first, one, second, two, three], campaignB)
    expect(ids(shown)).toEqual([first, one, second, two, three])
    await expect(order(shown.order_revision - 1, ids(shown), campaignB)).rejects.toThrow(/Stale/)
    for (const wrong of [
      [first, one, second, two],
      [first, one, second, two, three, three],
      [first, one, second, two, randomUUID()],
    ])
      await expect(order(shown.order_revision, wrong, campaignB)).rejects.toThrow(/Invalid request/)
    const named = shown.parts.find((p) => p.id === second)!
    await scalar('select public.delete_chronicle_part($1, $2, $3) result', [
      campaignB,
      second,
      named.revision,
    ])
    expect(ids(await book(campaignB))).toEqual([first, one, two, three])
  })

  it('lets only the DM delete a chapter, with its versions', async () => {
    await asUser(playerA)
    const id = randomUUID()
    const made = await create(id)
    const saved = await save(id, made.revision)
    await refused('select public.delete_chronicle_chapter($1, $2, $3)', [
      campaignA,
      id,
      saved.revision,
    ])
    await asUser(dmA)
    await expect(
      scalar('select public.delete_chronicle_chapter($1, $2, 1)', [campaignA, id]),
    ).rejects.toThrow(/Stale/)
    await scalar('select public.delete_chronicle_chapter($1, $2, $3) result', [
      campaignA,
      id,
      saved.revision,
    ])
    await asSystem()
    expect(
      await scalar<number>(
        'select count(*)::int result from private.chronicle_chapter_versions where chapter_id = $1',
        [id],
      ),
    ).toBe(0)
  })

  it('bumps the book signal only, so the rest of the chronicle does not reload', async () => {
    await asUser(playerA)
    const id = randomUUID()
    const made = await create(id)
    const before = await signals()
    await asUser(playerA)
    await save(id, made.revision)
    await pen(id, 'release')
    const after = await signals()
    expect(after.revision).toBe(before.revision)
    expect(after.book_revision).toBe(before.book_revision + 2)
  })

  it('closes the book to Players when the DM switches the module off', async () => {
    await setModules(campaignA, dmA, [])
    await asUser(playerA)
    await refused('select public.get_chronicle_book($1)', [campaignA])
    await refused("select public.create_chronicle_chapter($1, $2, '{}')", [campaignA, randomUUID()])
    await asUser(dmA)
    expect((await book()).dm).toBe(true)
    await setModules(campaignA, dmA, ['chronicles'])
  })

  it('clears a deleted account from the book and removes a deleted campaign’s book', async () => {
    await asSystem()
    const def = await scalar<string>(
      "select pg_get_functiondef('public.delete_my_account(text,uuid)'::regprocedure) result",
    )
    expect(def).toContain('private.chronicle_chapter_authors where user_id = viewer')
    expect(def).toContain('public.chronicle_chapters set writer = null')
    expect(def).toContain('public.chronicle_book_parts set updated_by = null')
    await db.query('delete from public.campaigns where id = $1', [campaignB])
    for (const table of [
      'public.chronicle_chapters',
      'public.chronicle_book_parts',
      'private.chronicle_chapter_versions',
    ])
      expect(
        await scalar<number>(`select count(*)::int result from ${table} where campaign_id = $1`, [
          campaignB,
        ]),
      ).toBe(0)
  })
})
