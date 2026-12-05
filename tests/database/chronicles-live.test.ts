import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-218: live notes during the session, closed into one chapter draft.
const db = new PGlite()
type Json = Record<string, unknown>
type Author = { id: string; name: string | null } | null
type LiveNote = Json & {
  id: string
  session_id: string
  kind: string
  body: string
  dm_only: boolean
  fact_id: string | null
  picture: Json | null
  created_by: Author
}
type Session = Json & {
  id: string
  episode: number
  closed_at: string | null
  chapter_id: string | null
}
type Live = { dm: boolean; next_episode: number; session: Session | null; notes: LiveNote[] }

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
const andy = randomUUID()
const spy = randomUUID()
const tower = randomUUID()
const secretPicture = randomUUID()

const person = (id: string, payload: Json = {}, c = campaignA) =>
  scalar<Json>('select public.save_chronicle_person($1, $2, null, $3) result', [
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
  ])
async function picture(id: string, c: string, dmOnly = false) {
  await asSystem()
  await db.query(
    `insert into public.chronicle_pictures (id, campaign_id, episode, width, height, bytes, full_path,
       thumb_path, dm_only) values ($1, $2, null, 10, 10, 100, 'x/full.webp', 'x/thumb.webp', $3)`,
    [id, c, dmOnly],
  )
}

const live = (c = campaignA) => scalar<Live>('select public.get_chronicle_live($1) result', [c])
const add = (id: string, payload: Json, c = campaignA) =>
  scalar<{ note: LiveNote; session: Session }>(
    'select public.add_chronicle_live_note($1, $2, $3) result',
    [
      c,
      id,
      JSON.stringify({
        kind: 'text',
        dm_only: false,
        noted_at: new Date().toISOString(),
        ...payload,
      }),
    ],
  )
const drop = (id: string, c = campaignA) =>
  scalar<Json>('select public.delete_chronicle_live_note($1, $2) result', [c, id])
const close = (session: string, chapter: string, payload: Json = {}, c = campaignA) =>
  scalar<{ session: Session; chapter: (Json & { id: string; episode: number }) | null }>(
    'select public.close_chronicle_session($1, $2, $3, $4) result',
    [
      c,
      session,
      chapter,
      JSON.stringify({ episode: 4, title: 'The island', played_on: null, ...payload }),
    ],
  )
const liveSignal = async (c = campaignA) => {
  await asSystem()
  return (
    (
      await db.query<{ live: number }>(
        'select live_revision::int as live from public.chronicle_signals where campaign_id = $1',
        [c],
      )
    ).rows[0]?.live ?? 0
  )
}
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()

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
  await asUser(dmA)
  await scalar('select public.save_chronicle_episode($1, $2, null, $3) result', [
    campaignA,
    randomUUID(),
    JSON.stringify({ number: 2, title: '', played_on: null }),
  ])
  await picture(tower, campaignA)
  await picture(secretPicture, campaignA, true)
}, 180000)
afterAll(() => db.close())

describe('live notes access', () => {
  it('keeps anon, outsiders, inactive members and other DMs out', async () => {
    await asAnon()
    await refused('select public.get_chronicle_live($1)', [campaignA])
    await refused('select public.add_chronicle_live_note($1, $2, $3)', [
      campaignA,
      randomUUID(),
      '{}',
    ])
    for (const who of [outsider, inactive, dmB]) {
      await asUser(who)
      await refused('select public.get_chronicle_live($1)', [campaignA])
      await refused('select public.add_chronicle_live_note($1, $2, $3)', [
        campaignA,
        randomUUID(),
        JSON.stringify({ kind: 'text', body: 'Hi', dm_only: false, noted_at: minutesAgo(1) }),
      ])
      await refused('select public.delete_chronicle_live_note($1, $2)', [campaignA, randomUUID()])
      await refused('select public.close_chronicle_session($1, $2, $3, $4)', [
        campaignA,
        randomUUID(),
        randomUUID(),
        JSON.stringify({ episode: 1, title: '' }),
      ])
      await refused('select public.get_chronicle_session_notes($1, $2)', [campaignA, randomUUID()])
    }
  })

  it('keeps one campaign DM out of another campaign', async () => {
    await asUser(dmA)
    await refused('select public.get_chronicle_live($1)', [campaignB])
  })

  it('keeps the tables closed to clients', async () => {
    for (const table of ['chronicle_sessions', 'chronicle_session_notes']) {
      await asUser(dmA)
      await refused(`select * from public.${table}`, [], /permission denied/)
      await refused(`delete from public.${table}`, [], /permission denied/)
    }
  })

  it('refuses a Player while the DM keeps Crónicas from Players', async () => {
    const c = await campaign(dmB, 'Closed chronicle')
    await join(c, dmB, playerA)
    await asUser(playerA)
    await refused('select public.get_chronicle_live($1)', [c])
  })
})

describe('taking notes', () => {
  let session: Session
  const first = randomUUID()

  it('opens the session for the next episode with the first note, and sends it once', async () => {
    await asUser(playerA)
    const before = await live()
    expect(before.session).toBeNull()
    expect(before.next_episode).toBe(3)
    const signal = await liveSignal()
    await asUser(playerA)
    const answer = await add(first, { body: `@{${andy}} sees the tower`, noted_at: minutesAgo(30) })
    session = answer.session
    expect(session.episode).toBe(3)
    expect(answer.note.created_by?.id).toBe(playerA)
    expect(await liveSignal()).toBe(signal + 1)
    await asUser(playerA)
    const again = await add(first, { body: `@{${andy}} sees the tower`, noted_at: minutesAgo(29) })
    expect(again.note.id).toBe(first)
    await asUser(playerA)
    expect((await live()).notes.filter((n) => n.id === first)).toHaveLength(1)
    await refused(
      'select public.add_chronicle_live_note($1, $2, $3)',
      [
        campaignA,
        first,
        JSON.stringify({
          kind: 'text',
          body: 'Something else',
          dm_only: false,
          noted_at: minutesAgo(1),
        }),
      ],
      /Stale revision/,
    )
    await asUser(playerA2)
    await refused(
      'select public.add_chronicle_live_note($1, $2, $3)',
      [
        campaignA,
        first,
        JSON.stringify({
          kind: 'text',
          body: `@{${andy}} sees the tower`,
          dm_only: false,
          noted_at: minutesAgo(1),
        }),
      ],
      /Stale revision/,
    )
  })

  it('sorts notes by the moment they were taken, a late offline one included', async () => {
    await asUser(playerA2)
    const late = randomUUID()
    await add(late, { body: 'The boat leaves', noted_at: minutesAgo(45) })
    await asUser(playerA)
    const notes = (await live()).notes
    expect(notes.map((n) => n.id).slice(0, 2)).toEqual([late, first])
    await asUser(playerA2)
    await drop(late)
  })

  it('keeps DM-only notes and references from Players, without a signal', async () => {
    await asUser(playerA)
    await refused('select public.add_chronicle_live_note($1, $2, $3)', [
      campaignA,
      randomUUID(),
      JSON.stringify({ kind: 'text', body: 'Hidden', dm_only: true, noted_at: minutesAgo(1) }),
    ])
    await refused(
      'select public.add_chronicle_live_note($1, $2, $3)',
      [
        campaignA,
        randomUUID(),
        JSON.stringify({
          kind: 'text',
          body: `@{${spy}} is here`,
          dm_only: false,
          noted_at: minutesAgo(1),
        }),
      ],
      /Unavailable/,
    )
    await asUser(dmA)
    await refused(
      'select public.add_chronicle_live_note($1, $2, $3)',
      [
        campaignA,
        randomUUID(),
        JSON.stringify({
          kind: 'text',
          body: `@{${spy}} is here`,
          dm_only: false,
          noted_at: minutesAgo(1),
        }),
      ],
      /Unavailable/,
    )
    await refused(
      'select public.add_chronicle_live_note($1, $2, $3)',
      [
        campaignA,
        randomUUID(),
        JSON.stringify({
          kind: 'picture',
          body: '',
          picture_id: secretPicture,
          dm_only: false,
          noted_at: minutesAgo(1),
        }),
      ],
      /Unavailable/,
    )
    const signal = await liveSignal()
    await asUser(dmA)
    const secret = randomUUID()
    await add(secret, {
      body: `@{${spy}} lied about the ship`,
      dm_only: true,
      noted_at: minutesAgo(20),
    })
    expect(await liveSignal()).toBe(signal)
    await asUser(playerA)
    expect((await live()).notes.some((n) => n.id === secret)).toBe(false)
    await asUser(dmA)
    expect((await live()).notes.find((n) => n.id === secret)?.dm_only).toBe(true)
  })

  it('saves a milestone at once and takes it back with its note', async () => {
    await asUser(playerA)
    const fact = randomUUID()
    const id = randomUUID()
    await add(id, {
      kind: 'milestone',
      body: 'Swears revenge',
      person_id: andy,
      fact_id: fact,
      noted_at: minutesAgo(10),
    })
    await asSystem()
    const saved = (
      await db.query<{ from_episode: number; body: string }>(
        'select from_episode, body from public.chronicle_facts where id = $1',
        [fact],
      )
    ).rows[0]
    expect(saved).toEqual({ from_episode: 3, body: 'Swears revenge' })
    await asUser(playerA2)
    await refused('select public.delete_chronicle_live_note($1, $2)', [campaignA, id])
    await asUser(playerA)
    expect(await drop(id)).toEqual({ id, deleted: true })
    expect(await drop(id)).toEqual({ id, deleted: true })
    await asSystem()
    expect(
      (await db.query('select 1 from public.chronicle_facts where id = $1', [fact])).rows,
    ).toHaveLength(0)
  })

  it('closes into one draft: blocks in order, DM notes apart, the episode corrected', async () => {
    await asUser(playerA)
    const fact = randomUUID()
    const milestone = randomUUID()
    await add(milestone, {
      kind: 'milestone',
      body: 'Swears revenge',
      person_id: andy,
      fact_id: fact,
      noted_at: minutesAgo(15),
    })
    const photo = randomUUID()
    await add(photo, {
      kind: 'picture',
      body: 'The lighthouse',
      picture_id: tower,
      noted_at: minutesAgo(12),
    })
    const skipped = randomUUID()
    await add(skipped, { body: 'Off topic', noted_at: minutesAgo(11) })

    await asUser(playerA)
    await refused('select public.close_chronicle_session($1, $2, $3, $4)', [
      campaignA,
      session.id,
      randomUUID(),
      JSON.stringify({ episode: 4, title: '' }),
    ])
    await asUser(dmB)
    await refused('select public.close_chronicle_session($1, $2, $3, $4)', [
      campaignA,
      session.id,
      randomUUID(),
      JSON.stringify({ episode: 4, title: '' }),
    ])

    await asUser(dmA)
    const chapterId = randomUUID()
    const closed = await close(session.id, chapterId, { skip: [skipped], played_on: '2026-12-04' })
    expect(closed.chapter?.id).toBe(chapterId)
    expect(closed.chapter?.episode).toBe(4)
    expect(closed.session.closed_at).not.toBeNull()

    const again = await close(session.id, randomUUID(), { episode: 9 })
    expect(again.chapter?.id).toBe(chapterId)
    await asSystem()
    expect(
      (
        await db.query('select 1 from public.chronicle_chapters where campaign_id = $1', [
          campaignA,
        ])
      ).rows,
    ).toHaveLength(1)

    await asUser(dmA)
    const page = await scalar<Json & { body: { content: Json[] }; dm_notes: Json[] }>(
      'select public.get_chronicle_chapter($1, $2) result',
      [campaignA, chapterId],
    )
    const kinds = page.body.content.map((b) => b.type)
    expect(kinds).toEqual(['paragraph', 'milestone', 'picture'])
    expect(page.body.content[0]).toMatchObject({
      content: [
        { type: 'mention', attrs: { id: andy } },
        { type: 'text', text: ' sees the tower' },
      ],
    })
    expect(page.body.content[2]).toMatchObject({
      attrs: { pictures: [tower], caption: 'The lighthouse' },
    })
    expect(page.dm_notes).toHaveLength(1)
    expect(page.dm_notes[0]).toMatchObject({
      body: 'The spy lied about the ship',
      place: 'page',
      place_index: 0,
    })
    expect(JSON.stringify(page.body)).not.toContain('Off topic')

    await asSystem()
    const moved = await db.query<{ episode: number }>(
      `select from_episode as episode from public.chronicle_facts where id = $1
       union all select episode from public.chronicle_pictures where id = $2`,
      [fact, tower],
    )
    expect(moved.rows.map((r) => r.episode)).toEqual([4, 4])

    await asUser(playerA)
    const read = await scalar<{ session: Session; notes: LiveNote[] }>(
      'select public.get_chronicle_session_notes($1, $2) result',
      [campaignA, chapterId],
    )
    expect(read.session.chapter_id).toBe(chapterId)
    expect(read.notes.some((n) => n.dm_only)).toBe(false)
    expect(read.notes.length).toBeGreaterThan(2)
    await refused(
      'select public.delete_chronicle_live_note($1, $2)',
      [campaignA, skipped],
      /Session closed/,
    )
  })

  it('opens a new session after the close, for the next episode', async () => {
    await asUser(playerA)
    expect((await live()).session).toBeNull()
    const answer = await add(randomUUID(), { body: 'Next morning', noted_at: minutesAgo(1) })
    expect(answer.session.episode).toBe(5)
    expect(answer.session.id).not.toBe(session.id)
  })

  it('validates what a note holds', async () => {
    await asUser(dmA)
    for (const payload of [
      { kind: 'text', body: '' },
      { kind: 'text', body: 'x'.repeat(1001) },
      { kind: 'chant', body: 'Hi' },
      { kind: 'milestone', body: 'No person', fact_id: randomUUID() },
      {
        kind: 'milestone',
        body: `@{${andy}} in a milestone`,
        person_id: andy,
        fact_id: randomUUID(),
      },
      { kind: 'picture', body: '', picture_id: tower, dm_only: true },
      { kind: 'text', body: 'Hi', noted_at: 'the day before' },
      { kind: 'text', body: 'Hi', person_id: andy },
    ])
      await refused(
        'select public.add_chronicle_live_note($1, $2, $3)',
        [
          campaignA,
          randomUUID(),
          JSON.stringify({ dm_only: false, noted_at: minutesAgo(1), ...payload }),
        ],
        /Invalid request/,
      )
  })
})

describe('what the DM hides after a note was taken', () => {
  let bay: string
  const varis = randomUUID()
  const ally = randomUUID()
  const cove = randomUUID()
  const chapterId = randomUUID()
  const ids = { secret: randomUUID(), milestone: randomUUID(), mention: randomUUID(), photo: '' }
  const page = (c: string) =>
    scalar<Json & { body: { content: Json[] }; dm_notes: Json[] }>(
      'select public.get_chronicle_chapter($1, $2) result',
      [c, chapterId],
    )

  beforeAll(async () => {
    bay = await campaign(dmA, 'Hidden Bay')
    await join(bay, dmA, playerA)
    await setModules(bay, dmA, ['chronicles'])
    await asUser(dmA)
    await person(varis, { name: 'Varis' }, bay)
    await person(ally, { name: 'Ally' }, bay)
    await picture(cove, bay)
    ids.photo = randomUUID()
  })

  it('keeps a session holding only DM notes out of a Player’s sight', async () => {
    await asUser(dmA)
    await add(
      ids.secret,
      { body: 'The plan is a trap', dm_only: true, noted_at: minutesAgo(20) },
      bay,
    )
    await asUser(playerA)
    expect((await live(bay)).session).toBeNull()
  })

  it('stops sending Players what is hidden now, and drafts it as DM notes', async () => {
    await asUser(playerA)
    await add(
      ids.milestone,
      {
        kind: 'milestone',
        body: 'Betrays the king',
        person_id: varis,
        fact_id: randomUUID(),
        noted_at: minutesAgo(15),
      },
      bay,
    )
    // The session a DM note opened starts, for a Player, with the first note they may read.
    const opened = (await live(bay)).session!
    expect(opened.opened_by).toMatchObject({ id: playerA })
    expect(new Date(String(opened.opened_at)).getTime()).toBeGreaterThan(Date.parse(minutesAgo(16)))
    await add(
      ids.mention,
      { body: `@{${varis}} met @{${ally.toUpperCase()}} at dawn`, noted_at: minutesAgo(14) },
      bay,
    )
    await add(
      ids.photo,
      { kind: 'picture', body: 'The cove', picture_id: cove, noted_at: minutesAgo(13) },
      bay,
    )

    await asUser(dmA)
    const shown = (await scalar<{ people: (Json & { id: string; revision: number })[] }>(
      'select public.get_chronicles($1) result',
      [bay],
    ))!.people.find((p) => p.id === varis)!
    await scalar('select public.save_chronicle_person($1, $2, $3, $4) result', [
      bay,
      varis,
      shown.revision,
      JSON.stringify({
        name: 'Varis',
        aliases: [],
        role: '',
        faction: '',
        place: '',
        played_by: '',
        shape: 'circle',
        size: 2,
        first_episode: null,
        dm_only: true,
      }),
    ])
    await asSystem()
    await db.query('update public.chronicle_pictures set dm_only = true where id = $1', [cove])

    await asUser(playerA)
    const seen = await live(bay)
    expect(seen.notes.map((n) => n.id)).toEqual([ids.mention])
    expect(seen.notes[0]!.body).toBe(` met @{${ally.toUpperCase()}} at dawn`)
    expect(JSON.stringify(seen)).not.toContain(varis)
    await refused(
      'select public.delete_chronicle_live_note($1, $2)',
      [bay, ids.milestone],
      /Unavailable/,
    )

    await asUser(dmA)
    expect((await live(bay)).notes).toHaveLength(4)
    const session = (await live(bay)).session!
    await close(session.id, chapterId, { episode: 3, title: 'The bay' }, bay)
    const drafted = await page(bay)
    const shared = JSON.stringify(drafted.body)
    for (const hidden of ['Betrays the king', 'The cove', 'The plan is a trap', varis])
      expect(shared).not.toContain(hidden)
    expect(drafted.dm_notes.map((d) => d.body).sort()).toEqual([
      'The cove',
      'The plan is a trap',
      'Varis: Betrays the king',
    ])
    // The paragraph the DM notes hang from has its own id, not a DM-only note's.
    expect(shared).not.toContain(ids.secret.replace(/-/g, ''))

    await asUser(playerA)
    const read = await page(bay)
    expect(JSON.stringify(read)).not.toContain('Betrays the king')
    const folded = await scalar<{ notes: LiveNote[] }>(
      'select public.get_chronicle_session_notes($1, $2) result',
      [bay, chapterId],
    )
    expect(folded.notes.map((n) => n.id)).toEqual([ids.mention])
  })

  it('lets only the DM take a note away after the close, keeping its fact', async () => {
    await asUser(playerA)
    await refused(
      'select public.delete_chronicle_live_note($1, $2)',
      [bay, ids.mention],
      /Session closed/,
    )
    await asUser(dmA)
    expect(await drop(ids.milestone, bay)).toMatchObject({ deleted: true })
    await asSystem()
    expect(
      (await db.query('select 1 from public.chronicle_facts where person_id = $1', [varis])).rows,
    ).toHaveLength(1)
  })

  it('reads a mention in capitals as the same person, so a hidden one is refused', async () => {
    await asUser(playerA)
    await refused(
      'select public.add_chronicle_live_note($1, $2, $3)',
      [
        campaignA,
        randomUUID(),
        JSON.stringify({
          kind: 'text',
          body: `@{${spy.toUpperCase()}} watches`,
          dm_only: false,
          noted_at: minutesAgo(1),
        }),
      ],
      /Unavailable/,
    )
  })
})
