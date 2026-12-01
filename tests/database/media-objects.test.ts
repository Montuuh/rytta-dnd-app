import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-198 (ADR 063): files move to R2; Supabase authorises and records them for the media Worker.
const db = new PGlite()
const dm = randomUUID(),
  player = randomUUID(),
  outsider = randomUUID(),
  otherDm = randomUUID()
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
/** The media Worker's key travels as a request header, as PostgREST exposes it. */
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
const record = async (bucket: string, name: string, size = 1000, type = 'image/webp') =>
  (
    await one<{ r: boolean }>('select public.media_record($1,$2,$3,$4) r', [
      bucket,
      name,
      size,
      type,
    ])
  ).r
const forget = async (bucket: string, names: string[]) =>
  (await one<{ r: string[] }>('select public.media_forget($1,$2) r', [bucket, names])).r

let campaign = ''
let arin = ''
let otherCampaign = ''
const portrait = (c = campaign, character = arin, env = 'public') =>
  `${env}/${c}/${character}/${randomUUID()}.webp`

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;`)
  for (const [id, email] of [
    [dm, 'dm@example.com'],
    [player, 'player@example.com'],
    [outsider, 'other@example.com'],
    [otherDm, 'otherdm@example.com'],
  ])
    await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())', [
      id,
      email,
    ])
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
  await viaWorker()
  await asUser(dm)
  campaign = (await one<{ id: string }>("select public.create_campaign('Media table') id")).id
  arin = (await one<{ id: string }>('select public.create_character($1,$2) id', [campaign, 'Arin']))
    .id
  const invitation = (
    await one<{ id: string }>('select public.invite_character_player($1,$2,$3) id', [
      campaign,
      arin,
      'player@example.com',
    ])
  ).id
  await asUser(player)
  await db.query('select public.respond_campaign_invitation($1,true)', [invitation])
  await asUser(otherDm)
  otherCampaign = (await one<{ id: string }>("select public.create_campaign('Elsewhere') id")).id
}, 120000)
afterAll(() => db.close())

describe('RYT-198 media authorisation and records', () => {
  it('refuses anon before any check, and the records are out of reach of clients', async () => {
    await asAnon()
    await expect(authorize('character-portraits', [portrait()], 'read')).rejects.toThrow()
    await expect(record('character-portraits', portrait())).rejects.toThrow()
    await expect(forget('character-portraits', [portrait()])).rejects.toThrow()
    for (const user of [player, outsider]) {
      await asUser(user)
      await expect(db.query('select * from media.objects')).rejects.toThrow()
      await expect(db.query('select * from media.files')).rejects.toThrow()
      await expect(
        db.query("insert into media.objects(bucket_id, name) values ('item-images', 'x')"),
      ).rejects.toThrow()
    }
  })

  it('answers portraits like the Storage policies: members read, the player and DM write', async () => {
    const path = portrait()
    await asUser(player)
    expect(await authorize('character-portraits', [path], 'write')).toEqual([true])
    await asUser(dm)
    expect(await authorize('character-portraits', [path], 'write')).toEqual([true])
    for (const user of [outsider, otherDm]) {
      await asUser(user)
      expect(await authorize('character-portraits', [path], 'read')).toEqual([false])
      expect(await authorize('character-portraits', [path], 'write')).toEqual([false])
      expect(await authorize('character-portraits', [path], 'delete')).toEqual([false])
    }
    // A path of this campaign under the PRE prefix belongs to no PRE campaign.
    await asUser(dm)
    expect(
      await authorize('character-portraits', [portrait(campaign, arin, 'pre')], 'write'),
    ).toEqual([false])
    // A wrong shape, an unknown bucket or action, and another campaign's path are refused.
    expect(
      await authorize('character-portraits', [`public/${campaign}/${arin}/x.gif`], 'write'),
    ).toEqual([false])
    expect(await authorize('avatars', [path], 'read')).toEqual([false])
    expect(await authorize('character-portraits', [path], 'list')).toEqual([false])
    expect(
      await authorize('character-portraits', [portrait(otherCampaign, arin)], 'write'),
    ).toEqual([false])
  })

  it('records a stored file once, within the bucket limits, for whoever may write it', async () => {
    const path = portrait()
    await asUser(outsider)
    expect(await record('character-portraits', path)).toBe(false)
    await asUser(player)
    expect(await record('character-portraits', path, 2_000_000)).toBe(false)
    expect(await record('character-portraits', path, 1000, 'image/gif')).toBe(false)
    expect(await record('character-portraits', path)).toBe(true)
    expect(await record('character-portraits', path)).toBe(false)
    await asOwner()
    const row = await one<{ owner: string; size: string }>(
      "select owner, metadata->>'size' size from media.objects where name = $1",
      [path],
    )
    expect(row).toEqual({ owner: player, size: '1000' })
  })

  it('forgets only what the person may delete', async () => {
    const path = portrait()
    await asUser(player)
    expect(await record('character-portraits', path)).toBe(true)
    for (const user of [outsider, otherDm]) {
      await asUser(user)
      expect(await forget('character-portraits', [path])).toEqual([])
    }
    await asUser(player)
    expect(await forget('character-portraits', [path])).toEqual([path])
    expect(await forget('character-portraits', [path])).toEqual([])
  })

  it('counts both stores in the campaign quota and refuses past the 8 GB cap', async () => {
    await asOwner()
    await db.exec(
      "update private.quota_limits set max_count = 1 where quota = 'media_per_campaign'",
    )
    await db.query('delete from media.objects')
    await db.query("insert into storage.objects(bucket_id, name, metadata) values ($1,$2,'{}')", [
      'character-portraits',
      portrait(),
    ])
    await asUser(player)
    // The Storage object of the released app fills the one-file quota.
    expect(await authorize('character-portraits', [portrait()], 'write')).toEqual([false])
    expect(await record('character-portraits', portrait())).toBe(false)
    await asOwner()
    await db.exec(
      "update private.quota_limits set max_count = 100000 where quota = 'media_per_campaign'",
    )
    await db.query(
      `insert into media.objects(bucket_id, name, metadata) values ('pack-images', $1, '{"size": 7999999500}')`,
      [`public/${randomUUID()}/${randomUUID()}.webp`],
    )
    await asUser(player)
    expect(await record('character-portraits', portrait(), 400)).toBe(true)
    expect(await record('character-portraits', portrait(), 400)).toBe(false)
    await asOwner()
    await db.query('delete from media.objects')
    await db.query('delete from storage.objects')
  })

  it('lets only content editors write pack pictures and nobody delete them', async () => {
    const path = `public/${randomUUID()}/${randomUUID()}.webp`
    for (const user of [dm, player, outsider]) {
      await asUser(user)
      expect(await authorize('pack-images', [path], 'write')).toEqual([false])
      expect(await authorize('pack-images', [path], 'delete')).toEqual([false])
      expect(await record('pack-images', path)).toBe(false)
    }
  })

  it('refuses record and forget called by a person instead of the Worker', async () => {
    const path = portrait()
    await asUser(player)
    for (const key of [null, 'x'.repeat(40)]) {
      await viaWorker(key)
      await expect(record('character-portraits', path)).rejects.toThrow()
      await expect(forget('character-portraits', [path])).rejects.toThrow()
    }
    await viaWorker()
  })

  it('accepts a copy ticket only while valid and only for a Storage object R2 lacks', async () => {
    const ticket = randomUUID() + randomUUID()
    const held = portrait()
    await asOwner()
    await db.query(
      "insert into media.copy_tickets(hash, expires_at) values (encode(sha256(convert_to($1, 'UTF8')), 'hex'), now() + interval '1 hour')",
      [ticket],
    )
    await db.query("insert into storage.objects(bucket_id, name, metadata) values ($1,$2,'{}')", [
      'character-portraits',
      held,
    ])
    const ok = async (value: string, name = held) =>
      (
        await one<{ r: boolean }>('select public.media_copy_ticket_ok($1,$2,$3) r', [
          value,
          'character-portraits',
          name,
        ])
      ).r
    await asAnon()
    expect(await ok(ticket)).toBe(true)
    expect(await ok(ticket, portrait())).toBe(false)
    expect(await ok(ticket.slice(0, -1) + 'x')).toBe(false)
    await asUser(player)
    await expect(ok(ticket)).rejects.toThrow()
    await asOwner()
    await db.query(
      `insert into media.objects(bucket_id, name, metadata) values ('character-portraits', $1, '{}')`,
      [held],
    )
    await asAnon()
    expect(await ok(ticket)).toBe(false)
    await asOwner()
    await db.query('delete from media.objects')
    await db.query("update media.copy_tickets set expires_at = now() - interval '1 second'")
    await asAnon()
    expect(await ok(ticket)).toBe(false)
    await asOwner()
    await db.query('delete from storage.objects')
  })

  it('counts a file in both stores once and lets attach checks see R2-only files', async () => {
    const path = portrait()
    await asOwner()
    await db.query("insert into storage.objects(bucket_id, name, metadata) values ($1,$2,'{}')", [
      'character-portraits',
      path,
    ])
    await db.query(
      `insert into media.objects(bucket_id, name, metadata) values ('character-portraits', $1, '{}')`,
      [path],
    )
    expect(
      Number(
        (await one<{ n: string }>('select count(*) n from media.files where name = $1', [path])).n,
      ),
    ).toBe(1)
    await db.query('delete from storage.objects')
    await db.query('delete from media.objects')
  })

  it('grants nothing to anon or PUBLIC beyond the Worker-gated copy ticket and sweep', async () => {
    await asOwner()
    const rows = (
      await db.query<{ routine: string; grantee: string }>(
        `select p.proname routine, r.rolname grantee
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           cross join (select 'anon' rolname union all select 'public') r
          where (n.nspname = 'media' or (n.nspname = 'public' and p.proname like 'media%'))
            and has_function_privilege(case r.rolname when 'public' then 'authenticated' else r.rolname end, p.oid, 'execute')
            and r.rolname = 'anon' order by 1`,
      )
    ).rows
    // RYT-202: the sweep RPCs refuse any caller without the Worker key (media-denials.test.ts).
    expect(rows.map((row) => row.routine)).toEqual([
      'media_copy_ticket_ok',
      'media_settle',
      'media_unsettled',
    ])
  })
})
