import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-202: the full denial matrix of the media RPCs (every bucket and action, for anon, an
// outsider, a Player and the DM of another campaign) and the Worker-only reservation sweep.
const db = new PGlite()
const dm = randomUUID(),
  player = randomUUID(),
  outsider = randomUUID(),
  otherDm = randomUUID(),
  admin = randomUUID()
const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}
const asAnon = async () => {
  await db.exec('reset role; set role anon')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const asOwner = () => db.exec('reset role')
const workerKey = randomUUID() + randomUUID()
const viaWorker = (key: string | null = workerKey) =>
  db.query("select set_config('request.headers', $1, false)", [
    JSON.stringify(key ? { 'x-media-worker': key } : {}),
  ])
const one = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) =>
  (await db.query<T>(sql, args)).rows[0]!
const authorize = async (bucket: string, names: string[], action: string) =>
  (
    await one<{ r: boolean[] }>('select public.media_authorize($1,$2,$3) r', [
      bucket,
      names,
      action,
    ])
  ).r
const record = async (bucket: string, name: string, type: string) =>
  (await one<{ r: boolean }>('select public.media_record($1,$2,1000,$3) r', [bucket, name, type])).r
const forget = async (bucket: string, names: string[]) =>
  (await one<{ r: string[] }>('select public.media_forget($1,$2) r', [bucket, names])).r
type Settled = { stored: number; forgotten: { bucket: string; name: string }[] }
const unsettled = async (max = 100) =>
  (
    await one<{ r: { bucket: string; name: string }[] }>('select public.media_unsettled($1) r', [
      max,
    ])
  ).r
const settle = async (entries: unknown) =>
  (await one<{ r: Settled }>('select public.media_settle($1) r', [JSON.stringify(entries)])).r
const count = async (sql: string, args: unknown[] = []) => {
  await asOwner()
  return Number((await one<{ n: string }>(sql, args)).n)
}

let campaign = ''
let arin = ''
let bea = ''
let pack = ''
/** One path per bucket and shape, all in the DM's campaign (pack pictures in a draft pack). */
let matrix: { bucket: string; path: string; type: string }[] = []

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
      raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}',
      created_at timestamptz, last_sign_in_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
    create publication supabase_realtime;`)
  for (const [id, email] of [
    [dm, 'dm@example.com'],
    [player, 'player@example.com'],
    [outsider, 'other@example.com'],
    [otherDm, 'otherdm@example.com'],
    [admin, 'admin@example.com'],
  ])
    await db.query(
      'insert into auth.users(id,email,email_confirmed_at,created_at) values ($1,$2,now(),now())',
      [id, email],
    )
  await db.exec(`create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated, anon;
    grant select, insert, delete on storage.objects to authenticated;`)
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  await db.exec(relaxQuotasSql)
  await db.query(
    "insert into media.worker_keys(hash) values (encode(sha256(convert_to($1, 'UTF8')), 'hex'))",
    [workerKey],
  )
  await db.query('insert into private.super_admins (user_id) values ($1)', [admin])
  await viaWorker()

  await asUser(dm)
  campaign = (await one<{ id: string }>("select public.create_campaign('Media table') id")).id
  arin = (await one<{ id: string }>('select public.create_character($1,$2) id', [campaign, 'Arin']))
    .id
  bea = (await one<{ id: string }>('select public.create_character($1,$2) id', [campaign, 'Bea']))
    .id
  const invitation = (
    await one<{ id: string }>('select public.invite_character_player($1,$2,$3) id', [
      campaign,
      arin,
      'player@example.com',
    ])
  ).id
  const definition = (
    await one<{ r: { id: string } }>('select public.save_item_definition($1,null,null,$2,$3) r', [
      campaign,
      JSON.stringify({ name: 'Lantern', category: 'gear', value_gp: 5 }),
      randomUUID(),
    ])
  ).r.id
  const template = (
    await one<{ r: { id: string } }>(
      'select public.save_combatant_template($1,null,null,$2,$3) r',
      [campaign, JSON.stringify({ name: 'Goblin', max_hp: 7 }), randomUUID()],
    )
  ).r.id
  const shop = (
    await one<{ r: string }>('select public.save_shop($1,null,null,$2,$3) r', [
      campaign,
      JSON.stringify({ name: 'Market', visibility: 'party', mode: 'auto', resale_percent: 50 }),
      randomUUID(),
    ])
  ).r
  await asUser(player)
  await db.query('select public.respond_campaign_invitation($1,true)', [invitation])
  await asUser(otherDm)
  await db.query("select public.create_campaign('Elsewhere')")
  await asUser(admin)
  pack = (
    await one<{ r: { id: string } }>('select public.save_content_pack(null, null, $1, $2) r', [
      JSON.stringify({ slug: 'draft-pack', title_en: 'Draft', title_es: 'Borrador' }),
      randomUUID(),
    ])
  ).r.id

  const image = () => `${randomUUID()}.webp`
  const c = `public/${campaign}`
  matrix = [
    // Bea is a DM character nobody plays: the Player may not touch her portrait.
    { bucket: 'character-portraits', path: `${c}/${bea}/${image()}`, type: 'image/webp' },
    { bucket: 'item-images', path: `${c}/${definition}/${image()}`, type: 'image/webp' },
    { bucket: 'creature-images', path: `${c}/${template}/${image()}`, type: 'image/png' },
    { bucket: 'creature-images', path: `${c}/srd-goblin/${image()}`, type: 'image/webp' },
    { bucket: 'shop-images', path: `${c}/${shop}/${image()}`, type: 'image/jpeg' },
    { bucket: 'tabletop-media', path: `${c}/map/${image()}`, type: 'image/webp' },
    { bucket: 'tabletop-media', path: `${c}/card/${image()}`, type: 'image/webp' },
    { bucket: 'tabletop-media', path: `${c}/audio/${randomUUID()}.mp3`, type: 'audio/mpeg' },
    { bucket: 'pack-images', path: `public/${pack}/${image()}`, type: 'image/webp' },
  ]
}, 180000)
afterAll(() => db.close())

describe('RYT-202 media denial matrix', () => {
  it('lets the campaign DM and a super admin write every path of the matrix (control)', async () => {
    for (const { bucket, path } of matrix) {
      await asUser(bucket === 'pack-images' ? admin : dm)
      expect(await authorize(bucket, [path], 'write'), `${bucket} ${path}`).toEqual([true])
    }
    await asUser(player)
    const own = `public/${campaign}/${arin}/${randomUUID()}.webp`
    for (const action of ['read', 'write', 'delete'])
      expect(await authorize('character-portraits', [own], action)).toEqual([true])
  })

  it('refuses anon before any check, for every bucket and action', async () => {
    await asAnon()
    for (const { bucket, path, type } of matrix) {
      for (const action of ['read', 'write', 'delete'])
        await expect(authorize(bucket, [path], action)).rejects.toThrow(/Forbidden|permission/)
      await expect(record(bucket, path, type)).rejects.toThrow(/Forbidden|permission/)
      await expect(forget(bucket, [path])).rejects.toThrow(/Forbidden|permission/)
    }
  })

  it('refuses an outsider, the Player and another campaign DM every action they lack', async () => {
    for (const user of [outsider, player, otherDm]) {
      await asUser(user)
      for (const { bucket, path, type } of matrix) {
        const label = `${user === player ? 'player' : user === outsider ? 'outsider' : 'otherDm'} ${bucket} ${path}`
        // Unattached uploads, drafts and other campaigns' files are never readable for them.
        expect(await authorize(bucket, [path], 'read'), label).toEqual([false])
        expect(await authorize(bucket, [path], 'write'), label).toEqual([false])
        expect(await authorize(bucket, [path], 'delete'), label).toEqual([false])
        expect(await record(bucket, path, type), label).toBe(false)
      }
    }
    expect(await count('select count(*) n from media.objects')).toBe(0)
  })

  it('never lets them forget a recorded file, and lets the DM forget it', async () => {
    await asOwner()
    for (const { bucket, path, type } of matrix)
      await db.query(
        'insert into media.objects(bucket_id, name, owner, metadata) values ($1,$2,$3,$4)',
        [bucket, path, dm, JSON.stringify({ size: 1000, mimetype: type })],
      )
    for (const user of [outsider, player, otherDm]) {
      await asUser(user)
      for (const { bucket, path } of matrix) expect(await forget(bucket, [path])).toEqual([])
    }
    expect(await count('select count(*) n from media.objects')).toBe(matrix.length)
    // Pack pictures are never deleted (accepted in ADR 063); the campaign files are the DM's.
    await asUser(dm)
    for (const { bucket, path } of matrix)
      expect(await forget(bucket, [path])).toEqual(bucket === 'pack-images' ? [] : [path])
    await asUser(admin)
    expect(await forget('pack-images', [matrix.at(-1)!.path])).toEqual([])
    await asOwner()
    await db.query('delete from media.objects')
  })

  it('keeps PRE apart: a production campaign path under pre/ is refused even to its DM', async () => {
    for (const { bucket, path, type } of matrix) {
      const pre = path.replace(/^public\//, 'pre/')
      await asUser(bucket === 'pack-images' ? admin : dm)
      for (const action of ['read', 'write', 'delete'])
        expect(await authorize(bucket, [pre], action), `${bucket} ${pre}`).toEqual([false])
      expect(await record(bucket, pre, type)).toBe(false)
    }
  })

  it('refuses every authenticated actor that calls record or forget without the Worker key', async () => {
    for (const user of [dm, player, outsider, otherDm]) {
      await asUser(user)
      for (const key of [null, 'x'.repeat(40)]) {
        await viaWorker(key)
        for (const { bucket, path, type } of matrix) {
          await expect(record(bucket, path, type)).rejects.toThrow(/Forbidden/)
          await expect(forget(bucket, [path])).rejects.toThrow(/Forbidden/)
        }
      }
    }
    await viaWorker()
  })
})

describe('RYT-202 reservation sweep', () => {
  const portrait = () => `public/${campaign}/${arin}/${randomUUID()}.webp`
  const reserve = async (name = portrait()) => {
    await asUser(player)
    expect(await record('character-portraits', name, 'image/webp')).toBe(true)
    return name
  }
  const age = async (name: string, interval = '2 hours') => {
    await asOwner()
    await db.query(`update media.objects set created_at = now() - $2::interval where name = $1`, [
      name,
      interval,
    ])
  }
  const settled = (name: string) =>
    count('select count(*) n from media.objects where name = $1 and stored_at is not null', [name])
  const exists = (name: string) =>
    count('select count(*) n from media.objects where name = $1', [name])

  it('is out of reach of every person and of anon without the Worker key', async () => {
    for (const user of [dm, player, outsider, otherDm]) {
      await asUser(user)
      // Granted to anon only (the Worker's role); a signed-in session gets no execute at all.
      await expect(unsettled()).rejects.toThrow(/permission denied/)
      await expect(settle([])).rejects.toThrow(/permission denied/)
    }
    await asAnon()
    for (const key of [null, 'x'.repeat(40)]) {
      await viaWorker(key)
      await expect(unsettled()).rejects.toThrow(/Forbidden/)
      await expect(settle([])).rejects.toThrow(/Forbidden/)
    }
    await viaWorker()
    await asOwner()
    const grants = (
      await db.query<{ proname: string; anon: boolean; authenticated: boolean }>(
        `select p.proname, has_function_privilege('anon', p.oid, 'execute') anon,
            has_function_privilege('authenticated', p.oid, 'execute') authenticated
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname in ('media_unsettled', 'media_settle')
          order by p.proname`,
      )
    ).rows
    expect(grants).toEqual([
      { proname: 'media_settle', anon: true, authenticated: false },
      { proname: 'media_unsettled', anon: true, authenticated: false },
    ])
  })

  it('lists only unconfirmed reservations older than an hour, oldest first, at most 100', async () => {
    const fresh = await reserve()
    const old = await reserve()
    const older = await reserve()
    const confirmed = await reserve()
    await age(old, '2 hours')
    await age(older, '3 hours')
    await age(confirmed, '5 hours')
    await asAnon()
    expect(
      await settle([{ bucket: 'character-portraits', name: confirmed, stored: true }]),
    ).toEqual({
      stored: 1,
      forgotten: [],
    })
    expect(await unsettled()).toEqual([
      { bucket: 'character-portraits', name: older },
      { bucket: 'character-portraits', name: old },
    ])
    expect(await unsettled(1)).toEqual([{ bucket: 'character-portraits', name: older }])
    expect(await unsettled(0)).toHaveLength(1)
    expect(await unsettled(100000)).toHaveLength(2)
    expect((await unsettled()).map((entry) => entry.name)).not.toContain(fresh)
    await asOwner()
    await db.query('delete from media.objects')
  })

  it('forgets an old reservation R2 lacks, which frees its quota', async () => {
    await asOwner()
    await db.exec(
      "update private.quota_limits set max_count = 1 where quota = 'media_per_campaign'",
    )
    const stale = await reserve()
    await asUser(player)
    expect(await record('character-portraits', portrait(), 'image/webp')).toBe(false)
    await age(stale)
    await asAnon()
    expect(await settle([{ bucket: 'character-portraits', name: stale, stored: false }])).toEqual({
      stored: 0,
      forgotten: [{ bucket: 'character-portraits', name: stale }],
    })
    expect(await exists(stale)).toBe(0)
    await asUser(player)
    expect(await record('character-portraits', portrait(), 'image/webp')).toBe(true)
    await asOwner()
    await db.exec(
      "update private.quota_limits set max_count = 100000 where quota = 'media_per_campaign'",
    )
    await db.query('delete from media.objects')
  })

  it('never forgets a confirmed file or a fresh reservation, whatever the Worker reports', async () => {
    const confirmed = await reserve()
    const fresh = await reserve()
    await age(confirmed, '30 days')
    await asAnon()
    await settle([{ bucket: 'character-portraits', name: confirmed, stored: true }])
    expect(
      await settle([
        { bucket: 'character-portraits', name: confirmed, stored: false },
        { bucket: 'character-portraits', name: fresh, stored: false },
        { bucket: 'item-images', name: confirmed, stored: false },
      ]),
    ).toEqual({ stored: 0, forgotten: [] })
    expect(await exists(confirmed)).toBe(1)
    expect(await exists(fresh)).toBe(1)
    // A record marked before still counts (the upload tells "gone" from "already marked"), keeps
    // its first mark, and an unknown path counts nothing.
    await asOwner()
    const marked = await one<{ at: string }>(
      'select stored_at::text at from media.objects where name = $1',
      [confirmed],
    )
    await asAnon()
    expect(
      await settle([
        { bucket: 'character-portraits', name: confirmed, stored: true },
        { bucket: 'character-portraits', name: portrait(), stored: true },
      ]),
    ).toEqual({ stored: 1, forgotten: [] })
    await asOwner()
    expect(
      await one<{ at: string }>('select stored_at::text at from media.objects where name = $1', [
        confirmed,
      ]),
    ).toEqual(marked)
    expect(await settled(confirmed)).toBe(1)
    expect(await settled(fresh)).toBe(0)
    await asOwner()
    await db.query('delete from media.objects')
  })

  it('never lists a name the Worker could not look up, so it cannot block the queue', async () => {
    const odd = await reserve()
    const good = await reserve()
    await age(good, '2 hours')
    await asOwner()
    await db.query(
      "update media.objects set name = replace(name, 'public/', 'public/X'), created_at = now() - interval '3 hours' where name = $1",
      [odd],
    )
    await asAnon()
    expect(await unsettled()).toEqual([{ bucket: 'character-portraits', name: good }])
    await asOwner()
    await db.query('delete from media.objects')
  })

  it('refuses malformed and oversized settlements without touching a record', async () => {
    const stale = await reserve()
    await age(stale)
    await asAnon()
    const entry = { bucket: 'character-portraits', name: stale, stored: false }
    for (const bad of [
      null,
      {},
      [entry, 'x'],
      [{ ...entry, stored: 'false' }],
      [{ bucket: 'character-portraits', name: stale }],
      [{ bucket: 'character-portraits', name: stale, stored: null }],
      [{ name: stale, stored: false }],
      [{ bucket: 'character-portraits', name: [stale], stored: false }],
      Array.from({ length: 101 }, () => entry),
    ])
      await expect(settle(bad)).rejects.toThrow(/Invalid request/)
    expect(await exists(stale)).toBe(1)
    await asOwner()
    await db.query('delete from media.objects')
  })

  it('keeps the media records and helpers out of reach of anon and PUBLIC', async () => {
    await asOwner()
    const rows = (
      await db.query<{ routine: string }>(
        `select p.proname routine from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where (n.nspname = 'media' or (n.nspname = 'public' and p.proname like 'media%'))
            and has_function_privilege('anon', p.oid, 'execute') order by 1`,
      )
    ).rows
    expect(rows.map((row) => row.routine)).toEqual([
      'media_copy_ticket_ok',
      'media_settle',
      'media_unsettled',
    ])
    await asAnon()
    await expect(db.query('select * from media.objects')).rejects.toThrow()
    await expect(db.query('update media.objects set stored_at = now()')).rejects.toThrow()
  })
})
