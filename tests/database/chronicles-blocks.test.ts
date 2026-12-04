import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-217: chapter blocks (dialogue, letter, prophecy, roll, milestone, threads of the chapter),
// shared margin notes and DM notes kept apart from Players.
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

type Note = Json & {
  id: string
  revision: number
  block_id: string
  place: string
  dm_only: boolean
}
const chapter = (id: string, c = campaignA) =>
  scalar<Chapter & { body: Json; pictures: Json[]; notes: Note[]; dm_notes: Note[] }>(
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

const rpc =
  (name: string) =>
  (id: string, revision: number | null, payload: Json, c = campaignA) =>
    scalar<Json & { id: string; revision: number }>(
      `select public.${name}($1, $2, $3, $4) result`,
      [c, id, revision, JSON.stringify(payload)],
    )
const savePlot = rpc('save_chronicle_plot')
const plotPayload = (extra: Json = {}) => ({
  body: 'The tower will fall',
  people: [],
  from_episode: 1,
  closed_episode: null,
  x: 0,
  y: 0,
  dm_only: false,
  ...extra,
})
const saveFact = (id: string, payload: Json) =>
  rpc('save_chronicle_fact')(id, null, {
    certainty: 'confirmed',
    dm_only: false,
    kind: 'milestone',
    from_episode: 1,
    body: 'Crossed the sea',
    ...payload,
  })
const note = (id: string, revision: number | null, payload: Json, c = campaignA) =>
  scalar<Note>('select public.save_chronicle_book_note($1, $2, $3, $4) result', [
    c,
    id,
    revision,
    JSON.stringify({
      place: 'margin',
      colour: 'yellow',
      body: 'Remember the key',
      dm_only: false,
      place_index: 0,
      ...payload,
    }),
  ])
const dropNote = (id: string, revision: number, c = campaignA) =>
  scalar<Note>('select public.delete_chronicle_book_note($1, $2, $3) result', [c, id, revision])

/** A chapter written by the DM whose body is the given blocks; returns its id and revision. */
async function written(...blocks: Json[]) {
  await asUser(dmA)
  const id = randomUUID()
  await create(id)
  const saved = await save(id, 1, { body: doc(...blocks) })
  return { id, revision: saved.revision }
}

const block = (type: string, attrs: Json, content?: Json[]) => ({
  type,
  attrs: { id: `b-${randomUUID().slice(0, 8)}`, ...attrs },
  ...(content ? { content } : {}),
})
const text = (value: string) => ({ type: 'text', text: value })

describe('chronicles blocks and notes (RYT-217)', () => {
  it('keeps the note tables closed to clients and anon out of the note functions', async () => {
    await asUser(dmA)
    await refused('select * from public.chronicle_book_notes')
    await refused('select * from private.chronicle_dm_notes')
    await refused('select private.chronicle_book_note_json(gen_random_uuid(), true)')
    await asAnon()
    const id = randomUUID()
    await refused("select public.save_chronicle_book_note($1, $2, null, '{}')", [campaignA, id])
    await refused('select public.delete_chronicle_book_note($1, $2, 1)', [campaignA, id])
  })

  it('accepts every special block and refuses malformed ones', async () => {
    await asUser(dmA)
    const plot = await savePlot(randomUUID(), null, plotPayload())
    const fact = await saveFact(randomUUID(), { person_id: andy })
    const blocks = [
      block('dialogue', { person: andy }, [text('We ride at dawn.')]),
      block('dialogue', { person: null }, [text('Who goes there?')]),
      block('letter', { heading: 'To the council', signature: 'A friend' }, [para('Beware.')]),
      block('prophecy', { plot: plot.id, card: 'The Tower' }),
      block('roll', { die: 20, result: 23, natural: 20, check: 'Persuasion', person: andy }, [
        text('The gate opens'),
      ]),
      block('roll', { die: 100, result: -2, natural: null, check: null, person: null }),
      block('milestone', { fact: fact.id }),
      block('chapterThreads', {}),
    ]
    const { id } = await written(...blocks, para('After it all.'))
    expect(((await chapter(id)).body.content as Json[]).map((b) => b.type)).toEqual([
      ...blocks.map((b) => b.type),
      'paragraph',
    ])
    for (const bad of [
      block('roll', { die: 7, result: 3 }),
      block('roll', { die: 6, result: 3, natural: 7 }),
      block('roll', { die: 20, result: 1000 }),
      block('roll', { die: '20', result: 3 }),
      block('letter', { heading: 'Empty' }, []),
      block('letter', { heading: 'x'.repeat(121) }, [para('Long')]),
      block('letter', {}, [block('picture', { layout: 'full', pictures: [randomUUID()] })]),
      block('prophecy', { card: 'No plot' }),
      block('prophecy', { plot: 'not-an-id' }),
      block('prophecy', { plot: plot.id }, [para('No content')]),
      block('milestone', {}),
      block('dialogue', { person: andy, mood: 'angry' }, [text('Hi')]),
      block('dialogue', { person: 'andy' }, [text('Hi')]),
      block('chapterThreads', { episode: 3 }),
      { type: 'dmNote', attrs: { id: 'b-dmnote1' } },
    ])
      await expect(save(id, (await chapter(id)).revision, { body: doc(bad) })).rejects.toThrow(
        /Invalid request/,
      )
  })

  it('refuses new DM-only or foreign plots, facts and speakers, and keeps ones the chapter had', async () => {
    await asUser(dmA)
    const secretPlot = await savePlot(randomUUID(), null, plotPayload({ dm_only: true }))
    const secretFact = await saveFact(randomUUID(), { person_id: andy, dm_only: true })
    const spyFact = await saveFact(randomUUID(), { person_id: spy })
    const status = await saveFact(randomUUID(), {
      person_id: andy,
      kind: 'status',
      status: 'dead',
      body: '',
    })
    await asUser(dmB)
    const otherPerson = randomUUID()
    await person(otherPerson, {}, campaignB)
    await setModules(campaignB, dmB, ['chronicles'])
    await asUser(dmB)
    const foreignPlot = await savePlot(randomUUID(), null, plotPayload(), campaignB)
    const { id } = await written(para('Start.'))
    for (const bad of [
      block('prophecy', { plot: secretPlot.id }),
      block('prophecy', { plot: foreignPlot.id }),
      block('prophecy', { plot: randomUUID() }),
      block('milestone', { fact: secretFact.id }),
      block('milestone', { fact: spyFact.id }),
      block('milestone', { fact: status.id }),
      block('dialogue', { person: spy }, [text('Psst')]),
      block('dialogue', { person: otherPerson }, [text('Hello')]),
      block('roll', { die: 20, result: 4, person: spy }),
    ])
      await expect(save(id, (await chapter(id)).revision, { body: doc(bad) })).rejects.toThrow(
        /Invalid request/,
      )
    // Hidden after it was written: the chapter keeps it, and a save that keeps it passes.
    const plot = await savePlot(randomUUID(), null, plotPayload())
    const card = block('prophecy', { plot: plot.id })
    const kept = await written(card)
    await savePlot(plot.id, plot.revision, plotPayload({ dm_only: true }))
    await asUser(dmA)
    const more = await save(kept.id, kept.revision, { body: doc(card, para('More.')) })
    // Deleted since: the chapter keeps the id and still saves.
    const fact = await saveFact(randomUUID(), { person_id: andy })
    const milestone = block('milestone', { fact: fact.id })
    const withFact = await save(kept.id, more.revision, { body: doc(card, milestone) })
    await scalar('select public.delete_chronicle_plot($1, $2, $3) result', [
      campaignA,
      plot.id,
      plot.revision + 1,
    ])
    await scalar('select public.delete_chronicle_fact($1, $2, $3) result', [
      campaignA,
      fact.id,
      fact.revision,
    ])
    await save(kept.id, withFact.revision, { body: doc(card, milestone, para('Still here.')) })
    await expect(
      save(kept.id, withFact.revision + 1, {
        body: doc(card, milestone, block('prophecy', { plot: randomUUID() })),
      }),
    ).rejects.toThrow(/Invalid request/)
  })

  it('lets the whole table close a prophecy’s plot thread from an episode', async () => {
    await asUser(dmA)
    const plot = await savePlot(randomUUID(), null, plotPayload())
    await asUser(playerA)
    const closed = await savePlot(plot.id, plot.revision, plotPayload({ closed_episode: 3 }))
    expect(closed.closed_episode).toBe(3)
    const reopened = await savePlot(plot.id, closed.revision, plotPayload())
    expect(reopened.closed_episode).toBeNull()
  })

  it('lets the table keep shared margin notes and keeps DM notes from Players', async () => {
    const first = para('The gate.')
    const second = para('The hall.')
    const { id, revision } = await written(first, second)
    const anchor = (first.attrs as { id: string }).id
    const other = (second.attrs as { id: string }).id
    const before = await signals()

    await asUser(playerA)
    const shared = randomUUID()
    const made = await note(shared, null, { chapter_id: id, block_id: anchor })
    expect(made).toMatchObject({ revision: 1, place: 'margin', dm_only: false, block_id: anchor })
    expect((await note(shared, null, { chapter_id: id, block_id: anchor })).revision).toBe(1)
    await expect(
      note(shared, null, { chapter_id: id, block_id: anchor, body: 'Changed' }),
    ).rejects.toThrow(/Stale revision/)
    expect((await signals()).book_revision).toBeGreaterThan(before.book_revision)
    await asUser(playerA)
    await expect(
      note(randomUUID(), null, { chapter_id: id, block_id: 'b-missing1' }),
    ).rejects.toThrow(/Invalid request/)
    await expect(
      note(randomUUID(), null, { chapter_id: id, block_id: anchor, body: 'x'.repeat(281) }),
    ).rejects.toThrow(/Invalid request/)
    await refused('select public.save_chronicle_book_note($1, $2, null, $3)', [
      campaignA,
      randomUUID(),
      JSON.stringify({
        chapter_id: id,
        block_id: anchor,
        place: 'margin',
        place_index: 0,
        colour: 'pink',
        body: 'Mine',
        dm_only: true,
      }),
    ])
    await expect(
      note(randomUUID(), null, { chapter_id: id, block_id: anchor, place: 'page', dm_only: false }),
    ).rejects.toThrow(/Invalid request/)
    await asUser(playerA2)
    const edited = await note(shared, 1, {
      chapter_id: id,
      block_id: other,
      place_index: 1,
      colour: 'green',
    })
    expect(edited).toMatchObject({ revision: 2, block_id: other, colour: 'green' })

    const quiet = await signals()
    await asUser(dmA)
    const margin = randomUUID()
    const page = randomUUID()
    await note(margin, null, {
      chapter_id: id,
      block_id: anchor,
      dm_only: true,
      body: 'The cook lies',
    })
    await note(page, null, {
      chapter_id: id,
      block_id: other,
      place: 'page',
      place_index: 1,
      dm_only: true,
      body: 'x'.repeat(1500),
    })
    expect((await signals()).book_revision).toBe(quiet.book_revision)
    await asUser(dmA)
    const seen = await chapter(id)
    expect(seen.notes.map((n) => n.id)).toEqual([shared])
    expect(seen.dm_notes.map((n) => [n.id, n.place])).toEqual([
      [margin, 'margin'],
      [page, 'page'],
    ])

    for (const player of [playerA, playerA2]) {
      await asUser(player)
      const read = await chapter(id)
      expect(read.dm_notes).toEqual([])
      expect(JSON.stringify(read)).not.toContain(margin)
      expect(JSON.stringify(read)).not.toContain(page)
      expect(JSON.stringify(read)).not.toContain('The cook lies')
      await expect(note(margin, 1, { chapter_id: id, block_id: anchor })).rejects.toThrow(
        /Unavailable/,
      )
      await expect(note(margin, null, { chapter_id: id, block_id: anchor })).rejects.toThrow(
        /Unavailable/,
      )
      await expect(dropNote(margin, 1)).rejects.toThrow(/Unavailable/)
      await expect(dropNote(page, 1)).rejects.toThrow(/Unavailable/)
    }

    // The DM moves a shared note to DM-only and back; hidden, it takes a new id, so its old id
    // answers a Player as a deleted note's does. Its place cannot change kind.
    await asUser(dmA)
    const hidden = await note(shared, 2, {
      chapter_id: id,
      block_id: other,
      place_index: 1,
      colour: 'green',
      dm_only: true,
    })
    expect(hidden).toMatchObject({ revision: 3, dm_only: true })
    expect(hidden.id).not.toBe(shared)
    await asUser(playerA)
    expect((await chapter(id)).notes).toEqual([])
    expect(JSON.stringify(await chapter(id))).not.toContain(hidden.id)
    await expect(note(shared, 2, { chapter_id: id, block_id: other })).rejects.toThrow(
      /Stale revision/,
    )
    await expect(dropNote(shared, 2)).rejects.toThrow(/Unavailable/)
    await asUser(dmA)
    const back = await note(hidden.id, 3, {
      chapter_id: id,
      block_id: other,
      place_index: 1,
      colour: 'green',
    })
    expect(back).toMatchObject({ revision: 4, dm_only: false })
    await expect(
      note(page, 1, { chapter_id: id, block_id: other, place: 'margin', dm_only: true }),
    ).rejects.toThrow(/Invalid request/)
    await expect(
      note(page, 1, { chapter_id: id, block_id: other, place: 'page', dm_only: false }),
    ).rejects.toThrow(/Invalid request/)

    // Deleting the anchored paragraph leaves the note in place; it can be anchored again.
    await save(id, revision, { body: doc(second) })
    const orphan = (await chapter(id)).dm_notes.find((n) => n.id === margin)!
    expect(orphan.block_id).toBe(anchor)
    const kept = await note(margin, 1, {
      chapter_id: id,
      block_id: anchor,
      dm_only: true,
      body: 'The cook lies, still',
    })
    expect(kept.revision).toBe(2)
    expect(
      (await note(margin, 2, { chapter_id: id, block_id: other, dm_only: true, body: 'Anchored' }))
        .block_id,
    ).toBe(other)

    await asUser(playerA)
    const gone = await dropNote(back.id, 4)
    expect(gone.id).toBe(back.id)
    await expect(dropNote(back.id, 4)).rejects.toThrow(/Unavailable/)
    // Undo: the same note saved again under its id continues its revisions.
    expect(
      (await note(back.id, null, { ...gone, chapter_id: id, block_id: other, colour: 'green' }))
        .revision,
    ).toBe(5)
    await expect(dropNote(back.id, 7)).rejects.toThrow(/Stale revision/)
    await asUser(dmA)
    expect((await dropNote(page, 1)).id).toBe(page)
  })

  it('refuses outsiders, inactive members and the DM of another campaign', async () => {
    const first = para('Somewhere.')
    const { id } = await written(first)
    const anchor = (first.attrs as { id: string }).id
    await asUser(dmA)
    const secret = await note(randomUUID(), null, {
      chapter_id: id,
      block_id: anchor,
      dm_only: true,
    })
    await asUser(playerA)
    const shared = await note(randomUUID(), null, { chapter_id: id, block_id: anchor })
    for (const who of [outsider, inactive, dmB]) {
      await asUser(who)
      await refused('select public.get_chronicle_chapter($1, $2)', [campaignA, id])
      await refused('select public.save_chronicle_book_note($1, $2, null, $3)', [
        campaignA,
        randomUUID(),
        JSON.stringify({
          chapter_id: id,
          block_id: anchor,
          place: 'margin',
          place_index: 0,
          colour: 'yellow',
          body: 'x',
          dm_only: false,
        }),
      ])
      await refused('select public.delete_chronicle_book_note($1, $2, 1)', [campaignA, shared.id])
      await refused('select public.delete_chronicle_book_note($1, $2, 1)', [campaignA, secret.id])
    }
    // The other campaign's DM, through their own campaign, reaches nothing of this one.
    await asUser(dmB)
    await expect(
      note(randomUUID(), null, { chapter_id: id, block_id: anchor }, campaignB),
    ).rejects.toThrow(/Unavailable/)
    await expect(dropNote(shared.id, 1, campaignB)).rejects.toThrow(/Unavailable/)
    await expect(dropNote(secret.id, 1, campaignB)).rejects.toThrow(/Unavailable/)
    await expect(
      note(secret.id, 1, { chapter_id: id, block_id: anchor, dm_only: true }, campaignB),
    ).rejects.toThrow(/Unavailable/)
    // Through a chapter of their own, A's note ids answer as unknown ones would for an edit.
    const own = para('Winter.')
    const ownId = randomUUID()
    await create(ownId, {}, campaignB)
    await save(ownId, 1, { body: doc(own) }, campaignB)
    const ownAnchor = (own.attrs as { id: string }).id
    for (const target of [shared, secret])
      await expect(
        note(
          target.id,
          1,
          { chapter_id: ownId, block_id: ownAnchor, dm_only: target === secret },
          campaignB,
        ),
      ).rejects.toThrow(/Unavailable/)
    await asUser(dmA)
    expect((await chapter(id)).notes.map((n) => n.id)).toEqual([shared.id])
    expect((await chapter(id)).dm_notes.map((n) => n.id)).toEqual([secret.id])
  })

  it("gives a deleted note back to its author on its deleter's Undo, and only the same text", async () => {
    const first = para('The stair.')
    const { id } = await written(first)
    const anchor = (first.attrs as { id: string }).id
    type Author = { id: string } | null
    const author = (n: Note) => (n.created_by as Author)?.id
    const tombs = async (noteId: string) => {
      await asSystem()
      return scalar<number>(
        'select count(*)::int result from private.chronicle_note_tombstones where id = $1',
        [noteId],
      )
    }

    // A Player's note, edited once, deleted by the DM: the DM's Undo keeps the Player as author.
    await asUser(playerA)
    const shared = randomUUID()
    await note(shared, null, { chapter_id: id, block_id: anchor })
    const edited = await note(shared, 1, {
      chapter_id: id,
      block_id: anchor,
      body: 'Mind the step',
    })
    await asUser(dmA)
    const gone = await dropNote(shared, 2)
    expect(await tombs(shared)).toBe(1)
    await asUser(dmA)
    const back = await note(shared, null, { ...gone, chapter_id: id })
    expect(back).toMatchObject({ revision: 3, body: 'Mind the step' })
    expect(author(back)).toBe(playerA)
    expect((back.updated_by as Author)?.id).toBe(dmA)
    expect(back.created_at).toBe(edited.created_at)
    expect(await tombs(shared)).toBe(0)
    // A retried Undo answers with the same note.
    await asUser(dmA)
    expect(await note(shared, null, { ...gone, chapter_id: id })).toMatchObject({
      id: shared,
      revision: 3,
    })

    // Other text under a deleted note's id is a new note by whoever writes it.
    await dropNote(shared, 3)
    const other = await note(shared, null, { chapter_id: id, block_id: anchor, body: 'Not hers' })
    expect(other.revision).toBe(1)
    expect(author(other)).toBe(dmA)
    expect(await tombs(shared)).toBe(0)

    // Only the deleter restores: another member's copy of the text is their own new note, and a
    // shared note the DM hid answers exactly as one the DM deleted.
    const probe = async (hide: boolean) => {
      await asUser(playerA2)
      const seen = randomUUID()
      await note(seen, null, { chapter_id: id, block_id: anchor, body: 'Gulls at dawn' })
      await asUser(dmA)
      if (hide)
        await note(seen, 1, {
          chapter_id: id,
          block_id: anchor,
          body: 'Gulls at dawn',
          dm_only: true,
        })
      else await dropNote(seen, 1)
      await asUser(playerA)
      const again = await note(seen, null, {
        chapter_id: id,
        block_id: anchor,
        body: 'Gulls at dawn',
      })
      return { revision: again.revision, author: author(again) }
    }
    const deleted = await probe(false)
    expect(deleted).toEqual({ revision: 1, author: playerA })
    expect(await probe(true)).toEqual(deleted)

    // A deleted DM note: a Player can neither restore it nor take its author by its id.
    await asUser(dmA)
    const secret = randomUUID()
    await note(secret, null, { chapter_id: id, block_id: anchor, dm_only: true, body: 'Trap' })
    await dropNote(secret, 1)
    await asUser(playerA)
    await expect(
      note(secret, null, { chapter_id: id, block_id: anchor, dm_only: true, body: 'Trap' }),
    ).rejects.toThrow(/Forbidden/)
    const taken = await note(secret, null, { chapter_id: id, block_id: anchor, body: 'Trap' })
    expect(taken.revision).toBe(1)
    expect(author(taken)).toBe(playerA)

    // Another campaign's DM, in their own chapter, neither reads nor replaces A's tombstones.
    await asUser(playerA)
    const third = randomUUID()
    await note(third, null, { chapter_id: id, block_id: anchor, body: 'Left behind' })
    await asUser(dmA)
    const left = await dropNote(third, 1)
    const own = para('Elsewhere.')
    const ownId = randomUUID()
    await asUser(dmB)
    await create(ownId, {}, campaignB)
    await save(ownId, 1, { body: doc(own) }, campaignB)
    const ownAnchor = (own.attrs as { id: string }).id
    const there = await note(
      third,
      null,
      { chapter_id: ownId, block_id: ownAnchor, body: 'Left behind' },
      campaignB,
    )
    expect(author(there)).toBe(dmB)
    await dropNote(third, 1, campaignB)
    await asUser(dmA)
    expect(author(await note(third, null, { ...left, chapter_id: id }))).toBe(playerA)

    // An old tombstone restores nothing and goes on the campaign's next note write.
    await asUser(playerA)
    const old = randomUUID()
    await note(old, null, { chapter_id: id, block_id: anchor, body: 'Long ago' })
    await asUser(dmA)
    await dropNote(old, 1)
    await asSystem()
    await scalar(
      "update private.chronicle_note_tombstones set deleted_at = now() - interval '2 days' where id = $1 returning 1 result",
      [old],
    )
    await asUser(dmA)
    const late = await note(old, null, { chapter_id: id, block_id: anchor, body: 'Long ago' })
    expect(author(late)).toBe(dmA)
    expect(late.revision).toBe(1)
    await asSystem()
    expect(
      await scalar<number>(
        "select count(*)::int result from private.chronicle_note_tombstones where deleted_at < now() - interval '1 day'",
      ),
    ).toBe(0)

    // The table stays closed to clients.
    await asUser(dmA)
    await refused('select * from private.chronicle_note_tombstones')
  })

  it('clears a deleted account from the notes and removes them with their chapter', async () => {
    await asSystem()
    const def = await scalar<string>(
      "select pg_get_functiondef('public.delete_my_account(text,uuid)'::regprocedure) result",
    )
    expect(def).toContain('public.chronicle_book_notes set created_by = null')
    expect(def).toContain('private.chronicle_dm_notes set updated_by = null')
    expect(def).toContain('private.chronicle_note_tombstones set created_by = null')
    expect(def).toContain('private.chronicle_note_tombstones set deleted_by = null')
    const first = para('Soon gone.')
    const { id } = await written(first)
    await note(randomUUID(), null, { chapter_id: id, block_id: (first.attrs as { id: string }).id })
    await asUser(dmA)
    await scalar('select public.delete_chronicle_chapter($1, $2, $3) result', [
      campaignA,
      id,
      (await chapter(id)).revision,
    ])
    await asSystem()
    expect(
      await scalar<number>(
        'select count(*)::int result from public.chronicle_book_notes where chapter_id = $1',
        [id],
      ),
    ).toBe(0)
  })
})
