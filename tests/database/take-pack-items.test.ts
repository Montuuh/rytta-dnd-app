import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-222: Players take common pack items when the DM turns the switch on (off by default).
const db = new PGlite()
type Json = Record<string, unknown>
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
const item = (key: string, name: string, extra: Json = {}) => ({
  kind: 'item',
  key,
  name_en: name,
  name_es: `${name} (es)`,
  data: {
    index: {
      category: 'gear',
      weightLb: 2,
      costCp: 150,
      properties: {},
      ...extra,
    },
    en: { description: `${name} text` },
    es: { description: `${name} texto` },
  },
})
let admin: string, dm: string, player: string, peer: string, outsider: string, otherDm: string
let srd: string, c: string, arin: string, bea: string

const listing = (q = '') =>
  scalar<{ enabled: boolean; items: Json[] }>(
    'select public.list_takeable_pack_items($1,$2,60) result',
    [c, q],
  )
const list = async (q = '') => (await listing(q)).items
const take = (character: string, key: string, amount = 1, request = randomUUID()) =>
  scalar<{ definition_id: string; created: boolean; quantity: number }>(
    'select public.take_pack_item($1,$2,$3,$4,$5,$6) result',
    [c, character, srd, key, amount, request],
  )
const toggle = (on: boolean, campaign = c) =>
  scalar<boolean>('select public.set_players_take_pack_items($1,$2) result', [campaign, on])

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
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  admin = await user('admin')
  dm = await user('dm')
  player = await user('player')
  peer = await user('peer')
  outsider = await user('outsider')
  otherDm = await user('otherdm')
  await asSystem()
  await db.query('insert into private.super_admins (user_id) values ($1)', [admin])
  await asUser(admin)
  srd = (
    await scalar<{ id: string }>('select public.save_content_pack(null, null, $1, $2) result', [
      JSON.stringify({ slug: 'srd-5-2-1', title_en: 'SRD', title_es: 'SRD' }),
      randomUUID(),
    ])
  ).id
  for (const e of [
    item('rope', 'Rope'),
    item('longsword', 'Longsword', { key: 'longsword', category: 'weapon', slot_kind: 'one_hand' }),
    item('flame-tongue', 'Flame tongue', { category: 'weapon', rarity: 'rare' }),
    item('net', 'Net'),
  ])
    await db.query('select public.save_content_entry($1, null, null, $2, $3)', [
      srd,
      JSON.stringify(e),
      randomUUID(),
    ])
  await db.query('select public.publish_content_pack($1, 0, $2)', [srd, randomUUID()])
  await asSystem()
  const revision = await scalar<number>(
    'select revision result from public.content_packs where id=$1',
    [srd],
  )
  await asUser(admin)
  await db.query('select public.set_content_pack_visibility($1, $2, $3, $4)', [
    srd,
    revision,
    'public',
    randomUUID(),
  ])
  await asUser(otherDm)
  await scalar('select public.create_campaign($1) result', ['Elsewhere'])
  await asUser(dm)
  c = await scalar<string>('select public.create_campaign($1) result', ['Market day'])
  for (const who of [player, peer]) {
    await asUser(dm)
    const invitation = await scalar<string>('select public.invite_campaign_member($1,$2) result', [
      c,
      emails.get(who),
    ])
    await asUser(who)
    await db.query('select public.respond_campaign_invitation($1, true)', [invitation])
  }
  await asUser(player)
  arin = await scalar<string>('select public.create_own_character($1,$2,$3) result', [
    c,
    'Arin',
    randomUUID(),
  ])
  await asUser(peer)
  bea = await scalar<string>('select public.create_own_character($1,$2,$3) result', [
    c,
    'Bea',
    randomUUID(),
  ])
  await asSystem()
  await db.query(
    "insert into public.campaign_content_hidden(campaign_id, pack_id, category, kind, key) values ($1,$2,'items','item','net')",
    [c, srd],
  )
}, 120000)
afterAll(() => db.close())

describe('taking pack items', () => {
  it('is off by default: Players can neither list nor take', async () => {
    await asSystem()
    expect(
      await scalar('select players_take_pack_items result from public.campaigns where id=$1', [c]),
    ).toBe(false)
    await asUser(player)
    expect(await listing()).toEqual({ enabled: false, items: [] })
    await expect(take(arin, 'rope')).rejects.toThrow('Forbidden')
    await expect(toggle(true)).rejects.toThrow('Forbidden')
    await asUser(dm)
    expect((await listing()).enabled).toBe(false)
    expect((await list()).length).toBe(2)
  })

  it('lists only common, visible items not yet in the storeroom', async () => {
    await asUser(dm)
    expect(await toggle(true)).toBe(true)
    await asUser(player)
    expect((await listing()).enabled).toBe(true)
    const names = (await list()).map((e) => e.name_en)
    expect(names.sort()).toEqual(['Longsword', 'Rope'])
    expect((await list('cuer')).length + (await list('rop')).length).toBe(1)
  })

  it('brings the item into the storeroom once and grants it', async () => {
    await asUser(player)
    const first = await take(arin, 'longsword', 2)
    expect(first).toMatchObject({ created: true, quantity: 2 })
    await asSystem()
    const def = (
      await db.query<Json>(
        'select basic_key, origin, name, value_gp::float, rarity from public.item_definitions where id=$1',
        [first.definition_id],
      )
    ).rows[0]
    expect(def).toMatchObject({
      basic_key: 'longsword',
      origin: 'srd',
      name: 'Longsword (es)',
      value_gp: 1.5,
      rarity: 'common',
    })
    await asUser(peer)
    const second = await take(bea, 'longsword')
    expect(second).toMatchObject({ created: false, definition_id: first.definition_id })
    await asUser(player)
    expect((await list()).map((e) => e.name_en)).toEqual(['Rope'])
    // Idempotent by request id.
    const key = randomUUID()
    const once = await take(arin, 'rope', 1, key)
    expect(await take(arin, 'rope', 1, key)).toEqual(once)
  })

  it('refuses rare, hidden and unknown items, other characters and outsiders', async () => {
    await asUser(player)
    await expect(take(arin, 'flame-tongue')).rejects.toThrow('Item unavailable')
    await expect(take(arin, 'net')).rejects.toThrow('Item unavailable')
    await expect(take(arin, 'nothing')).rejects.toThrow('Item unavailable')
    await expect(take(bea, 'rope')).rejects.toThrow('Forbidden')
    await expect(take(arin, 'rope', 0)).rejects.toThrow('Invalid quantity')
    for (const who of [outsider, otherDm]) {
      await asUser(who)
      await expect(list()).rejects.toThrow('Forbidden')
      await expect(take(arin, 'rope')).rejects.toThrow('Forbidden')
      await expect(toggle(false)).rejects.toThrow('Forbidden')
    }
    await asAnon()
    await expect(list()).rejects.toThrow(/permission denied/)
    await expect(take(arin, 'rope')).rejects.toThrow(/permission denied/)
  })

  it('turned off again, Players are refused while the DM still takes', async () => {
    await asUser(dm)
    expect(await toggle(false)).toBe(false)
    await asUser(player)
    await expect(take(arin, 'rope')).rejects.toThrow('Forbidden')
    await asUser(dm)
    expect((await take(arin, 'rope')).created).toBe(false)
  })
})
