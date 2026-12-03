import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-009: the Crónicas album. Pictures live once in a private bucket, recorded after their two
// files are uploaded; DM-only pictures and their files never reach a Player; removed pictures are
// purged with their files after 30 days by the media Worker's cron.
const db = new PGlite()
type Json = Record<string, unknown>
type Picture = Json & { id: string; revision: number; people: string[]; albums: string[] }
const bucket = 'chronicle-pictures'
const workerKey = randomUUID() + randomUUID()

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
const viaWorker = (key: string | null = workerKey) =>
  db.query("select set_config('request.headers', $1, false)", [
    JSON.stringify(key ? { 'x-media-worker': key } : {}),
  ])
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

let dmA: string, playerA: string, dmB: string, outsider: string
let campaignA: string, campaignB: string

const paths = (c: string, id: string) => ({
  full_path: `public/${c}/${id}/full.webp`,
  thumb_path: `public/${c}/${id}/thumb.webp`,
})
const authorize = (names: string[], action: string) =>
  scalar<boolean[]>('select public.media_authorize($1, $2, $3) result', [bucket, names, action])
const record = (name: string, size = 400000) =>
  scalar<boolean>('select public.media_record($1, $2, $3, $4) result', [
    bucket,
    name,
    size,
    'image/webp',
  ])
/** Uploads both files as `who` through the Worker, as the browser does before recording. */
async function upload(who: string, c: string, id: string, stored = true) {
  await asUser(who)
  const { full_path, thumb_path } = paths(c, id)
  expect(await record(full_path)).toBe(true)
  expect(await record(thumb_path, 30000)).toBe(true)
  if (!stored) return
  // The Worker confirms each file once R2 holds it.
  await asSystem()
  await db.query('update media.objects set stored_at = now() where name = any($1)', [
    [full_path, thumb_path],
  ])
  await asUser(who)
}
const picture = (c: string, id: string, extra: Json = {}) =>
  JSON.stringify({
    episode: 9,
    caption: '',
    alt: '',
    albums: [],
    people: [],
    dm_only: false,
    width: 2560,
    height: 1440,
    ...paths(c, id),
    ...extra,
  })
const add = (id: string, extra: Json = {}, c = campaignA) =>
  scalar<Picture>('select public.add_chronicle_picture($1, $2, $3) result', [
    c,
    id,
    picture(c, id, extra),
  ])
const save = (id: string, revision: number | null, payload: Json, c = campaignA) =>
  scalar<Picture>('select public.save_chronicle_picture($1, $2, $3, $4) result', [
    c,
    id,
    revision,
    JSON.stringify({
      episode: 9,
      caption: '',
      alt: '',
      albums: [],
      people: [],
      dm_only: false,
      ...payload,
    }),
  ])
const album = (c = campaignA) =>
  scalar<{ dm: boolean; pictures: Picture[]; albums: (Json & { id: string; revision: number })[] }>(
    'select public.get_chronicle_album($1) result',
    [c],
  )
const savePerson = (id: string, payload: Json) =>
  scalar<Json & { revision: number; portrait: Json | null }>(
    'select public.save_chronicle_person($1, $2, null, $3) result',
    [
      campaignA,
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
const people = (c = campaignA) =>
  scalar<{ people: (Json & { id: string; revision: number; portrait: Json | null })[] }>(
    'select public.get_chronicles($1) result',
    [c],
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
  await db.query(
    "insert into media.worker_keys(hash) values (encode(sha256(convert_to($1, 'UTF8')), 'hex'))",
    [workerKey],
  )
  await viaWorker()

  dmA = await user('dma')
  playerA = await user('playera')
  dmB = await user('dmb')
  outsider = await user('outsider')
  campaignA = await campaign(dmA, 'Eryndor')
  campaignB = await campaign(dmB, 'Winter Keep')
  await join(campaignA, dmA, playerA)
  await setModules(campaignA, dmA, ['chronicles'])
}, 180000)
afterAll(() => db.close())

describe('chronicles album (RYT-009)', () => {
  const tower = randomUUID()
  const dungeon = randomUUID()
  const andy = randomUUID()
  const quill = randomUUID()

  it('keeps the album tables closed to clients and anon out of every function', async () => {
    await asUser(playerA)
    await refused('select * from public.chronicle_pictures')
    await refused('select * from public.chronicle_albums')
    await asAnon()
    await refused('select public.get_chronicle_album($1)', [campaignA])
    await refused('select public.add_chronicle_picture($1, $2, $3)', [campaignA, tower, '{}'])
    await refused('select public.save_chronicle_picture($1, $2, 1, $3)', [campaignA, tower, '{}'])
    await refused('select public.remove_chronicle_picture($1, $2, 1, true)', [campaignA, tower])
    await refused('select public.save_chronicle_album($1, $2, null, $3)', [campaignA, tower, 'X'])
    await refused('select public.delete_chronicle_album($1, $2, 1)', [campaignA, tower])
    await refused('select public.set_chronicle_portrait($1, $2, 1, null)', [campaignA, tower])
    await refused('select public.media_authorize($1, $2, $3)', [bucket, ['x'], 'read'])
  })

  it('lets a Player upload, record and read a picture, and nobody else', async () => {
    await upload(playerA, campaignA, tower)
    await asUser(playerA)
    const added = await add(tower, { caption: 'The tower at dawn', albums: ['maps'] })
    expect(added).toMatchObject({
      caption: 'The tower at dawn',
      albums: ['maps'],
      episode: 9,
      bytes: 400000,
    })
    // A retried record with the same files is a replay.
    expect((await add(tower)).id).toBe(tower)
    const { full_path, thumb_path } = paths(campaignA, tower)
    expect(await authorize([full_path, thumb_path], 'read')).toEqual([true, true])
    // Recorded files are not overwritten or deleted through the Worker.
    expect(await authorize([full_path], 'write')).toEqual([false])
    expect(await authorize([full_path], 'delete')).toEqual([false])
    expect((await album()).pictures.map((p) => p.id)).toEqual([tower])

    for (const who of [outsider, dmB]) {
      await asUser(who)
      expect(await authorize([full_path, thumb_path], 'read')).toEqual([false, false])
      expect(await authorize([`public/${campaignA}/${randomUUID()}/full.webp`], 'write')).toEqual([
        false,
      ])
      await refused('select public.get_chronicle_album($1)', [campaignA])
      await refused('select public.add_chronicle_picture($1, $2, $3)', [
        campaignA,
        randomUUID(),
        picture(campaignA, randomUUID()),
      ])
      await refused('select public.save_chronicle_picture($1, $2, 1, $3)', [campaignA, tower, '{}'])
      await refused('select public.remove_chronicle_picture($1, $2, 1, true)', [campaignA, tower])
      await refused('select public.set_chronicle_portrait($1, $2, 1, $3)', [campaignA, andy, tower])
    }
  })

  it('records only the caller’s own files under the right campaign and id', async () => {
    const stolen = randomUUID()
    await upload(dmA, campaignA, stolen)
    await asUser(playerA)
    await refused(
      'select public.add_chronicle_picture($1, $2, $3)',
      [campaignA, stolen, picture(campaignA, stolen)],
      /Unavailable/,
    )
    const missing = randomUUID()
    await refused(
      'select public.add_chronicle_picture($1, $2, $3)',
      [campaignA, missing, picture(campaignA, missing)],
      /Unavailable/,
    )
    // Paths of another id or campaign are refused before any lookup.
    await refused(
      'select public.add_chronicle_picture($1, $2, $3)',
      [campaignA, missing, picture(campaignA, stolen)],
      /Invalid request/,
    )
    await refused(
      'select public.add_chronicle_picture($1, $2, $3)',
      [
        campaignA,
        missing,
        JSON.stringify({
          ...JSON.parse(picture(campaignA, missing)),
          ...paths(campaignB, missing),
        }),
      ],
      /Invalid request/,
    )
    // The DM's unrecorded upload can be deleted by its uploader or the DM, not by the Player.
    expect(await authorize([paths(campaignA, stolen).full_path], 'delete')).toEqual([false])
    await asUser(dmA)
    expect(await authorize([paths(campaignA, stolen).full_path], 'delete')).toEqual([true])
  })

  it('keeps DM-only pictures, their files and DM-only people away from Players', async () => {
    await asUser(dmA)
    await savePerson(andy, { name: 'Andy' })
    await savePerson(quill, { name: 'Quill', dm_only: true })
    await upload(dmA, campaignA, dungeon)
    await asUser(dmA)
    await add(dungeon, { caption: 'Under the tower', dm_only: true, albums: ['maps'] })
    const tagged = (await album()).pictures.find((p) => p.id === tower)!
    const both = await save(tower, tagged.revision, {
      caption: 'The tower at dawn',
      albums: ['maps'],
      people: [andy, quill],
    })
    expect(both.people.sort()).toEqual([andy, quill].sort())

    await asUser(playerA)
    const seen = await album()
    expect(seen.pictures.map((p) => p.id)).toEqual([tower])
    expect(seen.pictures[0]!.people).toEqual([andy])
    expect(JSON.stringify(seen)).not.toContain(dungeon)
    expect(await authorize(Object.values(paths(campaignA, dungeon)), 'read')).toEqual([
      false,
      false,
    ])
    await refused(
      'select public.save_chronicle_picture($1, $2, 1, $3)',
      [campaignA, dungeon, '{"dm_only":false}'],
      /Unavailable/,
    )
    await refused(
      'select public.remove_chronicle_picture($1, $2, 1, true)',
      [campaignA, dungeon],
      /Unavailable/,
    )
    await refused(
      'select public.set_chronicle_portrait($1, $2, 1, $3)',
      [campaignA, andy, dungeon],
      /Unavailable/,
    )
    // A Player never marks a picture DM only nor tags a DM-only person...
    const mine = randomUUID()
    await upload(playerA, campaignA, mine)
    await asUser(playerA)
    await refused('select public.add_chronicle_picture($1, $2, $3)', [
      campaignA,
      mine,
      picture(campaignA, mine, { dm_only: true }),
    ])
    await refused(
      'select public.add_chronicle_picture($1, $2, $3)',
      [campaignA, mine, picture(campaignA, mine, { people: [quill] })],
      /Unavailable/,
    )
    await refused('select public.save_chronicle_picture($1, $2, $3, $4)', [
      campaignA,
      tower,
      both.revision,
      JSON.stringify({ episode: 9, caption: '', alt: '', albums: [], people: [], dm_only: true }),
    ])
    // ...and saving keeps the DM-only tags the Player cannot see.
    const kept = await save(tower, both.revision, {
      caption: 'Dawn',
      albums: ['maps'],
      people: [andy],
    })
    expect(kept.people).toEqual([andy])
    await asUser(dmA)
    const full = (await album()).pictures.find((p) => p.id === tower)!
    expect(full.people.sort()).toEqual([andy, quill].sort())
    expect(full.caption).toBe('Dawn')
  })

  it('closes the album and its files when the module is off', async () => {
    await setModules(campaignA, dmA, [])
    await asUser(playerA)
    await refused('select public.get_chronicle_album($1)', [campaignA])
    expect(await authorize([paths(campaignA, tower).full_path], 'read')).toEqual([false])
    await setModules(campaignA, dmA, ['chronicles'])
  })

  it('removes to Removed, restores, and refuses stale or removed edits', async () => {
    await asUser(playerA)
    const current = (await album()).pictures.find((p) => p.id === tower)!
    await refused(
      'select public.remove_chronicle_picture($1, $2, $3, true)',
      [campaignA, tower, current.revision - 1],
      /Stale revision/,
    )
    const removed = await scalar<Picture>(
      'select public.remove_chronicle_picture($1, $2, $3, true) result',
      [campaignA, tower, current.revision],
    )
    expect(removed.removed_at).not.toBeNull()
    // Still readable so the Removed list can show it, but not editable.
    expect(await authorize([paths(campaignA, tower).thumb_path], 'read')).toEqual([true])
    await refused(
      'select public.save_chronicle_picture($1, $2, $3, $4)',
      [
        campaignA,
        tower,
        removed.revision,
        JSON.stringify({
          episode: 9,
          caption: '',
          alt: '',
          albums: [],
          people: [],
          dm_only: false,
        }),
      ],
      /Removed/,
    )
    const back = await scalar<Picture>(
      'select public.remove_chronicle_picture($1, $2, $3, false) result',
      [campaignA, tower, removed.revision],
    )
    expect(back.removed_at).toBeNull()
  })

  it('creates, renames and deletes named albums, leaving the pictures in place', async () => {
    const court = randomUUID()
    await asUser(playerA)
    const created = await scalar<Json & { revision: number }>(
      'select public.save_chronicle_album($1, $2, null, $3) result',
      [campaignA, court, 'The court'],
    )
    await refused(
      'select public.save_chronicle_album($1, $2, null, $3)',
      [campaignA, randomUUID(), 'the COURT'],
      /Album taken/,
    )
    await refused('select public.save_chronicle_album($1, $2, null, $3)', [campaignB, court, 'X'])
    const renamed = await scalar<Json & { revision: number }>(
      'select public.save_chronicle_album($1, $2, $3, $4) result',
      [campaignA, court, created.revision, 'Varn’s court'],
    )
    const current = (await album()).pictures.find((p) => p.id === tower)!
    const filed = await save(tower, current.revision, {
      caption: 'Dawn',
      albums: ['maps', court],
      people: [andy],
    })
    expect(filed.albums).toEqual(['maps', court])
    await refused(
      'select public.save_chronicle_picture($1, $2, $3, $4)',
      [
        campaignA,
        tower,
        filed.revision,
        JSON.stringify({
          episode: 9,
          caption: '',
          alt: '',
          albums: [randomUUID()],
          people: [],
          dm_only: false,
        }),
      ],
      /Invalid request/,
    )
    await db.query('select public.delete_chronicle_album($1, $2, $3)', [
      campaignA,
      court,
      renamed.revision,
    ])
    const after = await album()
    expect(after.albums).toEqual([])
    expect(after.pictures.find((p) => p.id === tower)!.albums).toEqual(['maps'])
  })

  it('sets portraits from visible pictures and shows a gap while the picture is removed', async () => {
    await asUser(playerA)
    const before = (await people()).people.find((p) => p.id === andy)!
    const set = await scalar<Json & { revision: number; portrait: Json }>(
      'select public.set_chronicle_portrait($1, $2, $3, $4) result',
      [campaignA, andy, before.revision, tower],
    )
    expect(set.portrait).toMatchObject({ id: tower, removed: false, ...paths(campaignA, tower) })
    const current = (await album()).pictures.find((p) => p.id === tower)!
    await db.query('select public.remove_chronicle_picture($1, $2, $3, true)', [
      campaignA,
      tower,
      current.revision,
    ])
    expect((await people()).people.find((p) => p.id === andy)!.portrait).toMatchObject({
      removed: true,
    })
    // A removed picture cannot become a portrait.
    await refused(
      'select public.set_chronicle_portrait($1, $2, $3, $4)',
      [campaignA, andy, set.revision, tower],
      /Unavailable/,
    )
    // The DM's portrait from a DM-only picture stays hidden from Players, who cannot replace it.
    await asUser(dmA)
    const quillNow = (await people()).people.find((p) => p.id === quill)!
    await db.query('select public.set_chronicle_portrait($1, $2, $3, $4)', [
      campaignA,
      quill,
      quillNow.revision,
      dungeon,
    ])
    const andyNow = (await people()).people.find((p) => p.id === andy)!
    const secretPortrait = await scalar<Json & { revision: number }>(
      'select public.set_chronicle_portrait($1, $2, $3, $4) result',
      [campaignA, andy, andyNow.revision, dungeon],
    )
    await asUser(playerA)
    expect((await people()).people.find((p) => p.id === andy)!.portrait).toBeNull()
    await refused('select public.set_chronicle_portrait($1, $2, $3, null)', [
      campaignA,
      andy,
      secretPortrait.revision,
    ])
  })

  it('refuses uploads past the album quota before any byte is stored', async () => {
    await asSystem()
    await db.query(
      "update private.quota_limits set max_count = 3 where quota = 'album_pictures_per_campaign'",
    )
    await asUser(playerA)
    expect(await authorize([`public/${campaignA}/${randomUUID()}/full.webp`], 'write')).toEqual([
      true,
    ])
    const fourth = randomUUID()
    await upload(playerA, campaignA, fourth)
    await asUser(playerA)
    await add(fourth)
    expect(await authorize([`public/${campaignA}/${randomUUID()}/full.webp`], 'write')).toEqual([
      false,
    ])
    expect(await record(`public/${campaignA}/${randomUUID()}/full.webp`)).toBe(false)
    await asSystem()
    await db.query(
      "update private.quota_limits set max_count = 1000 where quota = 'album_pictures_per_campaign'",
    )
    await db.query(
      "update private.quota_limits set max_count = 0 where quota = 'album_mb_per_campaign'",
    )
    await asUser(playerA)
    expect(await authorize([`public/${campaignA}/${randomUUID()}/full.webp`], 'write')).toEqual([
      false,
    ])
    await asSystem()
    await db.query(
      "update private.quota_limits set max_count = 1024 where quota = 'album_mb_per_campaign'",
    )
    // Larger than 4 MB or another type is refused by the bucket.
    await asUser(playerA)
    await expect(
      scalar('select public.media_record($1, $2, $3, $4) result', [
        bucket,
        `public/${campaignA}/${randomUUID()}/full.webp`,
        4194305,
        'image/webp',
      ]),
    ).resolves.toBe(false)
    await expect(
      scalar('select public.media_record($1, $2, $3, $4) result', [
        bucket,
        `public/${campaignA}/${randomUUID()}/full.webp`,
        1000,
        'image/gif',
      ]),
    ).resolves.toBe(false)
  })

  it('purges pictures removed 30 days ago and day-old unrecorded files, through the Worker only', async () => {
    await viaWorker(null)
    await asAnon()
    await refused('select public.media_expired(100)')
    await viaWorker()
    await asAnon()
    expect(await scalar('select public.media_expired(100) result')).toEqual([])
    const fresh = randomUUID()
    await upload(playerA, campaignA, fresh)
    await asSystem()
    await db.query(
      "update public.chronicle_pictures set removed_at = now() - interval '31 days' where id = $1",
      [tower],
    )
    // The DM's unrecorded upload from earlier is now a day old; the fresh one stays.
    await db.query(
      "update media.objects set created_at = now() - interval '2 days' where name not like $1",
      [`%/${fresh}/%`],
    )
    await asAnon()
    const gone = await scalar<{ bucket: string; name: string }[]>(
      'select public.media_expired(100) result',
    )
    const names = gone.map((g) => g.name)
    expect(names).toEqual(expect.arrayContaining(Object.values(paths(campaignA, tower))))
    expect(names.some((n) => n.includes(fresh))).toBe(false)
    expect(names.some((n) => n.includes(dungeon))).toBe(false)
    expect(gone.every((g) => g.bucket === bucket)).toBe(true)
    await asSystem()
    expect(
      (await db.query('select 1 from public.chronicle_pictures where id = $1', [tower])).rows,
    ).toHaveLength(0)
    expect(
      (await db.query('select 1 from media.objects where name = any($1)', [names])).rows,
    ).toHaveLength(0)
    // Portraits from pictures that are still kept are untouched.
    const andyRow = await db.query<{ portrait_id: string | null }>(
      'select portrait_id from public.chronicle_people where id = $1',
      [quill],
    )
    expect(andyRow.rows[0]!.portrait_id).toBe(dungeon)
  })

  it('accepts canonical ids only and records files confirmed in R2 and recent', async () => {
    await asUser(playerA)
    const id = randomUUID()
    // Another spelling of the same uuids would escape the quota counts.
    const odd = (u: string) => `${u.slice(0, 4)}-${u.slice(4, 8)}${u.slice(9)}`
    expect(
      await authorize(
        [`public/${odd(campaignA)}/${id}/full.webp`, `public/${campaignA}/${odd(id)}/full.webp`],
        'write',
      ),
    ).toEqual([false, false])
    expect(await authorize([`public/${campaignA.toUpperCase()}/${id}/full.webp`], 'write')).toEqual(
      [false],
    )
    // Recorded but not yet seen in R2: not a picture yet.
    await upload(playerA, campaignA, id, false)
    await refused(
      'select public.add_chronicle_picture($1, $2, $3)',
      [campaignA, id, picture(campaignA, id)],
      /Unavailable/,
    )
    // Seen in R2 but nearly a day old: the purge may take it at any moment.
    await asSystem()
    await db.query(
      "update media.objects set stored_at = now(), created_at = now() - interval '21 hours' where name like $1",
      [`%/${id}/%`],
    )
    await asUser(playerA)
    await refused(
      'select public.add_chronicle_picture($1, $2, $3)',
      [campaignA, id, picture(campaignA, id)],
      /Unavailable/,
    )
  })

  it('never forgets a production file for a PRE row that still names it', async () => {
    // A PRE copy keeps production paths; purging the PRE row must leave the production file.
    await asSystem()
    const kept = randomUUID()
    const { full_path, thumb_path } = paths(campaignA, kept)
    await db.exec(
      'create schema pre; create table pre.chronicle_pictures (like public.chronicle_pictures including defaults)',
    )
    await db.query(
      `insert into media.objects (bucket_id, name, owner, metadata, stored_at)
       values ($1, $2, $4, '{"size": 1000}', now()), ($1, $3, $4, '{"size": 100}', now())`,
      [bucket, full_path, thumb_path, playerA],
    )
    await db.query(
      `insert into pre.chronicle_pictures (id, campaign_id, episode, caption, alt, albums, people, width,
         height, bytes, full_path, thumb_path, dm_only, created_by, updated_by, removed_at)
       values ($1, $2, 9, '', '', '{}', '{}', 10, 10, 1000, $3, $4, false, $5, $5, now() - interval '31 days')`,
      [kept, campaignA, full_path, thumb_path, playerA],
    )
    await viaWorker()
    await asAnon()
    const gone = await scalar<{ name: string }[]>('select public.media_expired(100) result')
    expect(gone.map((g) => g.name).filter((n) => n.includes(kept))).toEqual([])
    await asSystem()
    expect(
      (await db.query('select 1 from pre.chronicle_pictures where id = $1', [kept])).rows,
    ).toHaveLength(0)
    expect(
      (
        await db.query('select 1 from media.objects where name = any($1)', [
          [full_path, thumb_path],
        ])
      ).rows,
    ).toHaveLength(2)
    await db.exec('drop schema pre cascade')
  })
})
