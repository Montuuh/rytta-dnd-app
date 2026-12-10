import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// The Crónicas audit of 7 December 2026: DM-only kinds, zones and albums (D3), erasing a change
// from the history (D2), deleted chapters kept 30 days (L2), renames that wait for the pen (D1),
// episode numbers that cannot move while named, and admin access without a name.
const db = new PGlite()
type Json = Record<string, unknown>
type Element = Json & { id: string; revision: number }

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
const closed = /Forbidden|Unavailable|permission denied/

const emails = new Map<string, string>()
async function user(label: string) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await asSystem()
  await db.query(
    'insert into auth.users(id, email, email_confirmed_at, created_at) values ($1, $2, now(), now())',
    [id, emails.get(id)],
  )
  await db.query(
    'insert into public.profiles(user_id, username) values ($1, $2) on conflict (user_id) do update set username = excluded.username',
    [id, label],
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

let dmA: string, playerA: string, dmB: string, outsider: string, admin: string
let campaignA: string

const rpc =
  (name: string) =>
  (id: string, revision: number | null, payload: Json, c = campaignA) =>
    scalar<Element>(`select public.${name}($1, $2, $3, $4) result`, [
      c,
      id,
      revision,
      JSON.stringify(payload),
    ])
const savePerson = rpc('save_chronicle_person')
const saveKind = rpc('save_chronicle_kind')
const saveThread = rpc('save_chronicle_thread')
const saveZone = rpc('save_chronicle_zone')
const saveEpisode = rpc('save_chronicle_episode')
const person = (name: string, extra: Json = {}) => ({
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
  ...extra,
})
const kindPayload = (name: string) => ({
  name,
  colour: '#8fb6f0',
  stroke: 'solid',
  width: 2,
  arrow: 'end',
  icon: null,
  position: 10,
})
const threadPayload = (from: string, to: string, kind: string) => ({
  from_person: from,
  to_person: to,
  kind_id: kind,
  motive: 'Old debt',
  certainty: 'confirmed',
  from_episode: 1,
  until_episode: null,
  picture_id: null,
  dm_only: false,
})
const zonePayload = (name: string) => ({
  name,
  colour: '#336699',
  x: 0,
  y: 0,
  width: 300,
  height: 200,
})
// Versions come from saves, not from creating a chapter.
async function writeChapter(
  id: string,
  revision: number,
  title: string,
  episode: number | null = null,
) {
  await db.query("select public.set_chronicle_pen($1, $2, 'take')", [campaignA, id])
  const saved = await scalar<Element>(
    'select public.save_chronicle_chapter($1, $2, $3, $4) result',
    [
      campaignA,
      id,
      revision,
      JSON.stringify({
        episode,
        title,
        summary: '',
        cover_id: null,
        body: { type: 'doc', content: [] },
      }),
    ],
  )
  await db.query("select public.set_chronicle_pen($1, $2, 'release')", [campaignA, id])
  return saved
}
const map = (c = campaignA) =>
  scalar<{ kinds: Element[]; threads: Element[]; zones: Element[] }>(
    "select public.get_chronicle_map($1, 'es') result",
    [c],
  )
const album = (c = campaignA) =>
  scalar<{ albums: Element[]; pictures: (Element & { albums: string[]; dm_only: boolean })[] }>(
    'select public.get_chronicle_album($1) result',
    [c],
  )
const history = (kind: string, id: string) =>
  scalar<(Json & { id: number; snapshot: Json })[]>(
    'select public.list_chronicle_history($1, $2, $3) result',
    [campaignA, kind, id],
  )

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
  dmB = await user('dmb')
  outsider = await user('outsider')
  admin = await user('the_admin')
  campaignA = await campaign(dmA, 'Eryndor')
  await campaign(dmB, 'Winter Keep')
  await join(campaignA, dmA, playerA)
  await asUser(dmA)
  await db.query('select public.set_campaign_modules($1, $2)', [campaignA, ['chronicles']])
}, 180000)
afterAll(() => db.close())

describe('DM-only kinds, zones and albums (D3 A)', () => {
  const andy = randomUUID()
  const bel = randomUUID()
  const secretKind = randomUUID()
  const openKind = randomUUID()
  const thread = randomUUID()
  const zone = randomUUID()
  const hiddenAlbum = randomUUID()
  const openAlbum = randomUUID()
  const onlyHidden = randomUUID()
  const both = randomUUID()
  const plain = randomUUID()
  let kindRevision = 0
  let zoneRevision = 0
  let albumRevision = 0

  beforeAll(async () => {
    await asUser(dmA)
    await savePerson(andy, null, person('Andy'))
    await savePerson(bel, null, person('Bel'))
    kindRevision = (await saveKind(secretKind, null, kindPayload('Traición'))).revision
    await saveKind(openKind, null, kindPayload('Amistad'))
    await saveThread(thread, null, threadPayload(andy, bel, secretKind))
    zoneRevision = (await saveZone(zone, null, zonePayload('La cripta'))).revision
    albumRevision = (
      await scalar<Element>('select public.save_chronicle_album($1, $2, null, $3) result', [
        campaignA,
        hiddenAlbum,
        'Spoilers',
      ])
    ).revision
    await scalar('select public.save_chronicle_album($1, $2, null, $3) result', [
      campaignA,
      openAlbum,
      'Mapas',
    ])
    await asSystem()
    for (const [id, albums] of [
      [onlyHidden, [hiddenAlbum]],
      [both, [hiddenAlbum, openAlbum]],
      [plain, []],
    ] as const)
      await db.query(
        `insert into public.chronicle_pictures (id, campaign_id, episode, albums, width, height, bytes,
           full_path, thumb_path) values ($1, $2, 1, $3, 10, 10, 100, $4, $5)`,
        [
          id,
          campaignA,
          albums,
          `public/${campaignA}/${id}/full.webp`,
          `public/${campaignA}/${id}/thumb.webp`,
        ],
      )
  })

  it('is set by the campaign DM only', async () => {
    const calls: [string, unknown[]][] = [
      [
        'select public.set_chronicle_kind_secret($1, $2, $3, true)',
        [campaignA, secretKind, kindRevision],
      ],
      [
        'select public.set_chronicle_zone_secret($1, $2, $3, true)',
        [campaignA, zone, zoneRevision],
      ],
      [
        'select public.set_chronicle_album_secret($1, $2, $3, true)',
        [campaignA, hiddenAlbum, albumRevision],
      ],
    ]
    for (const [sql, args] of calls) {
      await asAnon()
      await refused(sql, args)
      for (const who of [outsider, playerA, dmB]) {
        await asUser(who)
        await refused(sql, args, closed)
      }
    }
    await asUser(dmA)
    for (const [sql, args] of calls) await db.query(sql, args)
    const seen = await map()
    expect(seen.kinds.find((k) => k.id === secretKind)).toMatchObject({ dm_only: true })
    expect(seen.zones.find((z) => z.id === zone)).toMatchObject({ dm_only: true })
  })

  it('hides the kind, its threads, the zone and the album from Players', async () => {
    await asUser(playerA)
    const seen = await map()
    expect(seen.kinds.some((k) => k.id === secretKind)).toBe(false)
    expect(seen.threads.some((t) => t.id === thread)).toBe(false)
    expect(seen.zones.some((z) => z.id === zone)).toBe(false)
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'kind', secretKind],
      /Unavailable/,
    )
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'thread', thread],
      /Unavailable/,
    )
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'zone', zone],
      /Unavailable/,
    )
    const pictures = await album()
    expect(pictures.albums.map((a) => a.id)).toEqual([openAlbum])
    // A picture only in DM-only albums became a DM-only picture; one also elsewhere keeps showing.
    expect(pictures.pictures.map((p) => p.id).sort()).toEqual([both, plain].sort())
    expect(pictures.pictures.find((p) => p.id === both)!.albums).toEqual([openAlbum])
  })

  it('refuses a Player who edits, removes or uses them', async () => {
    await asUser(playerA)
    await refused(
      'select public.save_chronicle_kind($1, $2, $3, $4)',
      [campaignA, secretKind, kindRevision + 1, JSON.stringify(kindPayload('Otra'))],
      /Unavailable/,
    )
    await refused(
      'select public.delete_chronicle_kind($1, $2, $3, null)',
      [campaignA, secretKind, kindRevision + 1],
      /Unavailable/,
    )
    await refused(
      'select public.save_chronicle_thread($1, $2, null, $3)',
      [campaignA, randomUUID(), JSON.stringify(threadPayload(andy, bel, secretKind))],
      /Unavailable/,
    )
    await refused(
      'select public.save_chronicle_zone($1, $2, $3, $4)',
      [campaignA, zone, zoneRevision + 1, JSON.stringify(zonePayload('Otra'))],
      /Unavailable/,
    )
    await refused(
      'select public.delete_chronicle_zone($1, $2, $3)',
      [campaignA, zone, zoneRevision + 1],
      /Unavailable/,
    )
    await refused(
      'select public.save_chronicle_album($1, $2, $3, $4)',
      [campaignA, hiddenAlbum, albumRevision + 1, 'Otro'],
      /Unavailable/,
    )
    await refused(
      'select public.delete_chronicle_album($1, $2, $3)',
      [campaignA, hiddenAlbum, albumRevision + 1],
      /Unavailable/,
    )
    // Saving a picture keeps the DM-only album the Player cannot see, and cannot add one.
    const shown = (await album()).pictures.find((p) => p.id === both)!
    await scalar('select public.save_chronicle_picture($1, $2, $3, $4) result', [
      campaignA,
      both,
      shown.revision,
      JSON.stringify({
        episode: 1,
        caption: 'Hi',
        alt: '',
        albums: [openAlbum],
        people: [],
        dm_only: false,
      }),
    ])
    await asSystem()
    expect(
      (
        await db.query<{ albums: string[] }>(
          'select albums from public.chronicle_pictures where id = $1',
          [both],
        )
      ).rows[0]!.albums.sort(),
    ).toEqual([hiddenAlbum, openAlbum].sort())
    await asUser(playerA)
    const again = (await album()).pictures.find((p) => p.id === plain)!
    await refused(
      'select public.save_chronicle_picture($1, $2, $3, $4)',
      [
        campaignA,
        plain,
        again.revision,
        JSON.stringify({
          episode: 1,
          caption: 'Hi',
          alt: '',
          albums: [openAlbum, hiddenAlbum],
          people: [],
          dm_only: false,
        }),
      ],
      /Unavailable|Invalid request/,
    )
  })

  it('shows them again for the DM to share', async () => {
    await asUser(dmA)
    const kind = (await map()).kinds.find((k) => k.id === secretKind)!
    await db.query('select public.set_chronicle_kind_secret($1, $2, $3, false)', [
      campaignA,
      secretKind,
      kind.revision,
    ])
    await asUser(playerA)
    const seen = await map()
    expect(seen.kinds.some((k) => k.id === secretKind)).toBe(true)
    expect(seen.threads.some((t) => t.id === thread)).toBe(true)
  })

  it('keeps a deleted DM-only kind or zone, and the threads it had, from Players', async () => {
    const kind = randomUUID()
    const hiddenThread = randomUUID()
    await asUser(dmA)
    let revision = (await saveKind(kind, null, kindPayload('Secreto'))).revision
    await saveThread(hiddenThread, null, threadPayload(bel, andy, kind))
    await db.query('select public.set_chronicle_kind_secret($1, $2, $3, true)', [
      campaignA,
      kind,
      revision,
    ])
    revision = (await saveKind(kind, revision + 1, kindPayload('Secreto del rey'))).revision
    await db.query('select public.delete_chronicle_kind($1, $2, $3, $4)', [
      campaignA,
      kind,
      revision,
      openKind,
    ])
    const zoneNow = (await map()).zones.find((z) => z.id === zone)!
    await saveZone(zone, zoneNow.revision, zonePayload('La cripta del rey'))
    const zoneAfter = (await map()).zones.find((z) => z.id === zone)!
    await db.query('select public.delete_chronicle_zone($1, $2, $3)', [
      campaignA,
      zone,
      zoneAfter.revision,
    ])
    const logged = [...(await history('kind', kind)), ...(await history('zone', zone))]
    expect(logged.length).toBeGreaterThan(0)

    await asUser(playerA)
    expect((await map()).threads.some((t) => t.id === hiddenThread)).toBe(false)
    for (const [element, id] of [
      ['kind', kind],
      ['zone', zone],
      ['thread', hiddenThread],
    ] as const)
      await refused(
        'select public.list_chronicle_history($1, $2, $3)',
        [campaignA, element, id],
        /Unavailable/,
      )
    for (const entry of logged)
      await refused(
        'select public.restore_chronicle_revision($1, $2)',
        [campaignA, entry.id],
        /Unavailable/,
      )

    // The DM brings the kind back, still DM-only.
    await asUser(dmA)
    const deleted = (await history('kind', kind))[0]!
    await db.query('select public.restore_chronicle_revision($1, $2)', [campaignA, deleted.id])
    expect((await map()).kinds.find((k) => k.id === kind)).toMatchObject({ dm_only: true })
    await asUser(playerA)
    expect((await map()).kinds.some((k) => k.id === kind)).toBe(false)
  })
})

describe('erasing a change from the history (D2 A)', () => {
  const maren = randomUUID()
  let first = 0

  it('is the campaign DM’s, and the erased entry can be neither read nor restored', async () => {
    await asUser(dmA)
    const made = await savePerson(maren, null, person('Maren', { role: 'Es la espía' }))
    await savePerson(maren, made.revision, person('Maren', { role: 'Pescadera' }))
    const entries = await history('person', maren)
    first = entries.at(-1)!.id
    const call = 'select public.redact_chronicle_revision($1, $2)'
    await asAnon()
    await refused(call, [campaignA, first])
    for (const who of [outsider, playerA, dmB]) {
      await asUser(who)
      await refused(call, [campaignA, first], closed)
    }
    await asUser(dmA)
    await db.query(call, [campaignA, first])
    for (const who of [dmA, playerA]) {
      await asUser(who)
      const erased = (await history('person', maren)).find((e) => e.id === first)!
      expect(erased.snapshot).toEqual({ redacted: true })
      expect(JSON.stringify(await history('person', maren))).not.toContain('espía')
      await refused(
        'select public.restore_chronicle_revision($1, $2)',
        [campaignA, first],
        /Unavailable/,
      )
    }
  })

  it('erases a chapter version for the DM only; the chapter keeps its text', async () => {
    const id = randomUUID()
    await asUser(playerA)
    const made = await scalar<Element>(
      'select public.create_chronicle_chapter($1, $2, $3) result',
      [campaignA, id, JSON.stringify({ episode: null, played_on: null, title: 'El secreto' })],
    )
    expect(made.id).toBe(id)
    await writeChapter(id, made.revision, 'El secreto')
    const versions = await scalar<(Json & { id: number })[]>(
      'select public.list_chronicle_chapter_versions($1, $2) result',
      [campaignA, id],
    )
    const version = versions[0]!.id
    const call = 'select public.redact_chronicle_chapter_version($1, $2, $3)'
    await refused(call, [campaignA, id, version])
    for (const who of [dmB, outsider]) {
      await asUser(who)
      await refused(call, [campaignA, id, version], closed)
    }
    await asAnon()
    await refused(call, [campaignA, id, version])
    await asUser(dmA)
    await db.query(call, [campaignA, id, version])
    await asUser(playerA)
    const listed = await scalar<(Json & { id: number; redacted: boolean; title: string })[]>(
      'select public.list_chronicle_chapter_versions($1, $2) result',
      [campaignA, id],
    )
    expect(listed[0]).toMatchObject({ redacted: true, title: '' })
    await refused(
      'select public.get_chronicle_chapter_version($1, $2, $3)',
      [campaignA, id, version],
      /Unavailable/,
    )
    expect(
      (await scalar<Json>('select public.get_chronicle_chapter($1, $2) result', [campaignA, id]))
        .title,
    ).toBe('El secreto')
  })
})

describe('deleted chapters kept 30 days (L2 A)', () => {
  const id = randomUUID()
  const session = randomUUID()

  it('lists and restores a chapter with its versions, notes and session for the DM only', async () => {
    await asUser(playerA)
    const made = await scalar<Element>(
      'select public.create_chronicle_chapter($1, $2, $3) result',
      [campaignA, id, JSON.stringify({ episode: 7, played_on: null, title: 'El faro' })],
    )
    const written = await writeChapter(id, made.revision, 'El faro', 7)
    await asSystem()
    await db.query(
      `insert into public.chronicle_book_notes (id, campaign_id, chapter_id, block_id, place_index, colour, body)
         values ($1, $2, $3, 'block-001', 0, 'yellow', 'Mirad la torre')`,
      [randomUUID(), campaignA, id],
    )
    await db.query(
      `insert into public.chronicle_sessions (id, campaign_id, episode, opened_by, closed_at, chapter_id)
         values ($1, $2, 7, $3, now(), $4)`,
      [session, campaignA, dmA, id],
    )
    await asUser(dmA)
    await db.query('select public.delete_chronicle_chapter($1, $2, $3)', [
      campaignA,
      id,
      written.revision,
    ])
    expect(
      (
        await scalar<{ chapters: Element[] }>('select public.get_chronicle_book($1) result', [
          campaignA,
        ])
      ).chapters.some((c) => c.id === id),
    ).toBe(false)

    for (const call of [
      'select public.list_chronicle_removed_chapters($1)',
      'select public.restore_chronicle_chapter($1, $2)',
    ]) {
      const args = call.includes('$2') ? [campaignA, id] : [campaignA]
      await asAnon()
      await refused(call, args)
      for (const who of [outsider, playerA, dmB]) {
        await asUser(who)
        await refused(call, args, closed)
      }
    }
    await asUser(dmA)
    const removed = await scalar<Json[]>(
      'select public.list_chronicle_removed_chapters($1) result',
      [campaignA],
    )
    expect(removed).toEqual([expect.objectContaining({ id, title: 'El faro', episode: 7 })])
    const back = await scalar<Element & { title: string }>(
      'select public.restore_chronicle_chapter($1, $2) result',
      [campaignA, id],
    )
    expect(back).toMatchObject({ id, title: 'El faro' })
    await asUser(playerA)
    const versions = await scalar<Json[]>(
      'select public.list_chronicle_chapter_versions($1, $2) result',
      [campaignA, id],
    )
    expect(versions.length).toBeGreaterThan(0)
    await asSystem()
    expect(
      (await db.query('select 1 from public.chronicle_book_notes where chapter_id = $1', [id]))
        .rows,
    ).toHaveLength(1)
    expect(
      (
        await db.query<{ chapter_id: string }>(
          'select chapter_id from public.chronicle_sessions where id = $1',
          [session],
        )
      ).rows[0]!.chapter_id,
    ).toBe(id)
    await asUser(dmA)
    expect(
      await scalar<Json[]>('select public.list_chronicle_removed_chapters($1) result', [campaignA]),
    ).toEqual([])
  })
})

describe('restoring a deleted chapter safely (security review)', () => {
  it('refuses another campaign’s DM, even through their own campaign', async () => {
    const campaignB = await campaign(dmB, 'Northreach')
    await asUser(dmB)
    await db.query('select public.set_campaign_modules($1, $2)', [campaignB, ['chronicles']])
    await asUser(playerA)
    const id = randomUUID()
    await scalar('select public.create_chronicle_chapter($1, $2, $3) result', [
      campaignA,
      id,
      JSON.stringify({ episode: null, played_on: null, title: 'Ajeno' }),
    ])
    await asUser(dmB)
    await refused('select public.restore_chronicle_chapter($1, $2)', [campaignB, id], /Unavailable/)
  })

  it('brings a chapter back after one of its writers deleted their account', async () => {
    const ghost = await user('ghost')
    await join(campaignA, dmA, ghost)
    const id = randomUUID()
    await asUser(ghost)
    const made = await scalar<Element>(
      'select public.create_chronicle_chapter($1, $2, $3) result',
      [campaignA, id, JSON.stringify({ episode: null, played_on: null, title: 'La niebla' })],
    )
    const written = await writeChapter(id, made.revision, 'La niebla')
    await asUser(dmA)
    await db.query('select public.delete_chronicle_chapter($1, $2, $3)', [
      campaignA,
      id,
      written.revision,
    ])
    await asSystem()
    await db.query('delete from public.campaign_members where user_id = $1', [ghost])
    await db.query('delete from auth.users where id = $1', [ghost])
    await asUser(dmA)
    const back = await scalar<Element & { title: string }>(
      'select public.restore_chronicle_chapter($1, $2) result',
      [campaignA, id],
    )
    expect(back).toMatchObject({ id, title: 'La niebla' })
  })
})

describe('renames that wait for the pen (D1 A) and episode numbers', () => {
  it('refuses a rename while anyone writes, and lets an idle pen go', async () => {
    const id = randomUUID()
    await asUser(playerA)
    await scalar('select public.create_chronicle_chapter($1, $2, $3) result', [
      campaignA,
      id,
      JSON.stringify({ episode: 12, played_on: null, title: 'La torre' }),
    ])
    await db.query("select public.set_chronicle_pen($1, $2, 'take')", [campaignA, id])
    const episode = (
      await scalar<{ episodes: (Element & { number: number })[] }>(
        'select public.get_chronicles($1) result',
        [campaignA],
      )
    ).episodes.find((e) => e.number === 12)!
    // The writer too: their open editor would save the old title back.
    await refused(
      'select public.save_chronicle_episode($1, $2, $3, $4)',
      [
        campaignA,
        episode.id,
        episode.revision,
        JSON.stringify({ number: 12, title: 'Otra', played_on: null }),
      ],
      /Pen taken/,
    )
    await asSystem()
    await db.query(
      "update public.chronicle_chapters set writer_seen_at = now() - interval '5 minutes' where id = $1",
      [id],
    )
    await asUser(dmA)
    await saveEpisode(episode.id, episode.revision, { number: 12, title: 'Otra', played_on: null })
    const after = await scalar<Json & { title: string; writer: unknown }>(
      'select public.get_chronicle_chapter($1, $2) result',
      [campaignA, id],
    )
    expect(after).toMatchObject({ title: 'Otra', writer: null })
  })

  it('keeps the number of an episode that anything names', async () => {
    await asUser(playerA)
    const named = await saveEpisode(randomUUID(), null, {
      number: 30,
      title: 'Nombrado',
      played_on: null,
    })
    await savePerson(randomUUID(), null, person('Lilia', { first_episode: 30 }))
    await refused(
      'select public.save_chronicle_episode($1, $2, $3, $4)',
      [
        campaignA,
        named.id,
        named.revision,
        JSON.stringify({ number: 31, title: 'Nombrado', played_on: null }),
      ],
      /Episode in use/,
    )
    const free = await saveEpisode(randomUUID(), null, {
      number: 32,
      title: 'Libre',
      played_on: null,
    })
    expect(
      await saveEpisode(free.id, free.revision, { number: 33, title: 'Libre', played_on: null }),
    ).toMatchObject({ number: 33 })
  })
})

describe('admin access leaves no name (security M1)', () => {
  it('shows a change made through admin access without the admin’s username', async () => {
    await asSystem()
    await db.query('insert into private.super_admins (user_id) values ($1)', [admin])
    await db.query(
      `insert into private.admin_campaign_access (user_id, campaign_id, expires_at)
         values ($1, $2, now() + interval '1 hour')`,
      [admin, campaignA],
    )
    const id = randomUUID()
    await asUser(admin)
    await savePerson(id, null, person('Grell'))
    await asUser(playerA)
    const seen = (
      await scalar<{ people: (Element & { updated_by: { id: string; name: string | null } })[] }>(
        'select public.get_chronicles($1) result',
        [campaignA],
      )
    ).people.find((p) => p.id === id)!
    expect(seen.updated_by).toEqual({ id: admin, name: null })
    // The DM's own name still shows.
    await asUser(dmA)
    const own = randomUUID()
    await savePerson(own, null, person('Odo'))
    await asUser(playerA)
    const theirs = (
      await scalar<{ people: (Element & { updated_by: { name: string | null } })[] }>(
        'select public.get_chronicles($1) result',
        [campaignA],
      )
    ).people.find((p) => p.id === own)!
    expect(theirs.updated_by.name).toBe('dma')
  })
})
