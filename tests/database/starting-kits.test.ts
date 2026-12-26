import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-247: a quick character receives its starting kit (items and gold) once, from the base pack,
// and the DM can take it back.
const migration = '20270214120000_starting_kits.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type Entry = { key: string; name_en: string; name_es: string; data: { index: Json } }
type Line = { id: string; ref?: string; choose?: string[]; qty: number; equip?: string }
type Start = { options: { id: string; gold: number; items: Line[] }[] }
type Claimed = {
  kit_id: string
  status: string
  class_option: string | null
  background_option: string | null
  items: {
    side: string
    line: string
    ref: string
    qty: number
    definition_id: string
    item_id: string
    equip: string | null
    equipped: boolean
  }[]
  missing: { side: string; line: string; ref: string; qty: number }[]
  gold: number
  armor_class: number
}
type Undone = {
  kit_id: string
  items_back: { definition_id: string; qty: number }[]
  items_gone: { definition_id: string; qty: number }[]
  gold_back: number
  gold_short: number
}
type PreviewLine = Line & { available: boolean; available_refs?: string[] }
type PreviewKit = { options: { id: string; gold: number; items: PreviewLine[] }[] } | null
type Preview = {
  class: PreviewKit
  background: PreviewKit
  names: Record<string, { en: string; es: string }>
}
/** Every reference the returned options list: line refs and every member of a choice. */
const listedRefs = (view: Preview) =>
  new Set(
    [view.class, view.background].flatMap((kit) =>
      (kit?.options ?? []).flatMap((o) => o.items.flatMap((l) => l.choose ?? [l.ref!])),
    ),
  )

const srdClasses = JSON.parse(readFileSync('tests/fixtures/srd/classes.json', 'utf8')) as {
  classes: Entry[]
}
const srdOrigins = JSON.parse(readFileSync('tests/fixtures/srd/origins.json', 'utf8')) as {
  backgrounds: Entry[]
}
const startOf = (list: Entry[], key: string) =>
  list.find((e) => e.key === key)!.data.index.start as Start
const fighterKit = startOf(srdClasses.classes, 'fighter')
const soldierKit = startOf(srdOrigins.backgrounds, 'soldier')
const goldOf = (start: Start, id: string) => start.options.find((o) => o.id === id)!.gold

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
const rows = async <T = Json>(sql: string, args: unknown[] = []) => {
  await asSystem()
  return (await db.query<T>(sql, args)).rows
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

// The storeroom items the kits name, as SRD pack entries keyed by the legacy reference.
const kebab = (ref: string) => ref.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
const itemShape: Record<string, Json> = {
  chainMail: { category: 'armor', slot_kind: 'body', properties: { base: 16, dexCap: 0 } },
  studdedLeather: { category: 'armor', slot_kind: 'body', properties: { base: 12 } },
  leather: { category: 'armor', slot_kind: 'body', properties: { base: 11 } },
  chainShirt: { category: 'armor', slot_kind: 'body', properties: { base: 13, dexCap: 2 } },
  shield: { category: 'shield', slot_kind: 'shield', properties: { acBonus: 2 } },
  greatsword: { category: 'weapon', slot_kind: 'two_hands' },
  greataxe: { category: 'weapon', slot_kind: 'two_hands' },
  longbow: { category: 'weapon', slot_kind: 'two_hands' },
  shortbow: { category: 'weapon', slot_kind: 'two_hands' },
  arrows: { category: 'ammo' },
  // A pack of supplies: a kit's units never feed rations.
  dungeoneersPack: { category: 'consumable', properties: { rations: 10 } },
}
for (const ref of ['scimitar', 'mace', 'spear', 'dagger', 'shortsword', 'flail', 'javelin'])
  itemShape[ref] = { category: 'weapon', slot_kind: 'one_hand' }
// Not in any pack: lines naming them are missing.
const notInPack = new Set(['quiver', 'gamingSetDragonchess'])
const kitRefs = () => {
  const refs = new Set<string>()
  for (const entry of [...srdClasses.classes, ...srdOrigins.backgrounds])
    for (const option of (entry.data.index.start as Start | undefined)?.options ?? [])
      for (const line of option.items) for (const ref of line.choose ?? [line.ref!]) refs.add(ref)
  return [...refs].filter((ref) => !notInPack.has(ref))
}
const itemEntry = (ref: string) => ({
  kind: 'item',
  key: kebab(ref),
  name_en: ref,
  name_es: `${ref} (es)`,
  data: {
    index: {
      key: ref,
      category: 'gear',
      weightLb: 1,
      costCp: 100,
      properties: {},
      ...itemShape[ref],
    },
  },
})

async function pack(slug: string, entries: Json[]) {
  await asUser(admin)
  const id = (
    await scalar<{ id: string }>('select public.save_content_pack(null, null, $1, $2) result', [
      JSON.stringify({ slug, title_en: slug, title_es: slug }),
      randomUUID(),
    ])
  ).id
  for (const e of entries)
    await db.query('select public.save_content_entry($1, null, null, $2, $3)', [
      id,
      JSON.stringify(e),
      randomUUID(),
    ])
  await db.query('select public.publish_content_pack($1, 0, $2)', [id, randomUUID()])
  await asSystem()
  const revision = await scalar<number>(
    'select revision result from public.content_packs where id=$1',
    [id],
  )
  await asUser(admin)
  await db.query('select public.set_content_pack_visibility($1, $2, $3, $4)', [
    id,
    revision,
    'public',
    randomUUID(),
  ])
  return id
}

let admin: string, dm: string, player: string, peer: string, outsider: string, otherDm: string
let lapsed: string, srd: string, homebrew: string, c: string, other: string, bare: string
let arin: string, bea: string

const join = async (campaign: string, by: string, who: string) => {
  await asUser(by)
  const invitation = await scalar<string>('select public.invite_campaign_member($1,$2) result', [
    campaign,
    emails.get(who),
  ])
  await asUser(who)
  await db.query('select public.respond_campaign_invitation($1, true)', [invitation])
}
const abilities = { str: 15, dex: 14, con: 13, int: 10, wis: 12, cha: 8 }
async function sheet(character: string, classKey: string, backgroundKey: string, complete = true) {
  await asSystem()
  await db.query(
    "update public.character_sheets set status = case when $4 then 'complete' else 'draft' end, build = $2 || jsonb_build_object('backgroundKey', $3::text) where character_id = $1",
    [character, JSON.stringify({ classKey, baseAbilities: abilities }), backgroundKey, complete],
  )
}
/** Saves the sheet through the RPC with a changed build (level, HP and AC as they are). */
async function saveSheet(who: string, target: string, change: (build: Json) => Json) {
  const now = (
    await rows<{
      level: number
      max_hp: number
      armor_class: number
      build: Json
      revision: number
    }>(
      'select level, max_hp, armor_class, build, revision from public.character_sheets where character_id = $1',
      [target],
    )
  )[0]!
  await asUser(who)
  return scalar<number>('select public.save_character_sheet($1,$2,$3,$4,$5,$6,$7,true,$8) result', [
    c,
    target,
    now.revision,
    now.level,
    now.max_hp,
    now.armor_class,
    JSON.stringify(change(now.build)),
    randomUUID(),
  ])
}
const buildOf = async (target: string) =>
  (
    await rows<{ build: Json }>(
      'select build from public.character_sheets where character_id = $1',
      [target],
    )
  )[0]!.build
async function character(owner: string, name: string, campaign = c) {
  await asUser(owner)
  return scalar<string>('select public.create_own_character($1,$2,$3) result', [
    campaign,
    name,
    randomUUID(),
  ])
}
const choice = (
  classOption: string | null,
  backgroundOption: string | null,
  picks?: Json,
): Json => ({
  class_option: classOption,
  background_option: backgroundOption,
  ...(picks ? { picks } : {}),
})
const claim = (
  who: string,
  campaign: string,
  target: string,
  pick: Json,
  request: string = randomUUID(),
) =>
  asUser(who).then(() =>
    scalar<Claimed>('select public.claim_starting_kit($1,$2,$3,$4) result', [
      campaign,
      target,
      JSON.stringify(pick),
      request,
    ]),
  )
const undo = (who: string, campaign: string, target: string, request: string = randomUUID()) =>
  asUser(who).then(() =>
    scalar<Undone>('select public.undo_starting_kit($1,$2,$3) result', [campaign, target, request]),
  )
const preview = (who: string, campaign: string, cls: string | null, background: string | null) =>
  asUser(who).then(() =>
    scalar<Preview>('select public.preview_starting_kit($1,$2,$3) result', [
      campaign,
      cls,
      background,
    ]),
  )
const holdings = (target: string) =>
  rows<{ basic_key: string; quantity: number; equipped_slot: string | null; source: string }>(
    `select d.basic_key, i.quantity, i.equipped_slot, i.source from public.inventory_items i
       join public.item_definitions d on d.id = i.definition_id
      where i.character_id = $1 and i.quantity > 0 order by d.basic_key, i.equipped_slot nulls first`,
    [target],
  )
const goldNow = async (target: string) =>
  Number(
    (
      await rows<{ gold: string }>(
        'select gold from public.character_resources where character_id = $1',
        [target],
      )
    )[0]!.gold,
  )
const armorClass = async (target: string) =>
  (
    await rows<{ armor_class: number }>(
      'select armor_class from public.character_sheets where character_id = $1',
      [target],
    )
  )[0]!.armor_class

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
  for (const file of files.filter((f) => f < migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  // A PRE copied before this file receives the remapped DDL.
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of files.filter((f) => f >= migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))

  admin = await user('admin')
  dm = await user('dm')
  player = await user('player')
  peer = await user('peer')
  outsider = await user('outsider')
  otherDm = await user('otherdm')
  lapsed = await user('lapsed')
  await asSystem()
  await db.query('insert into private.super_admins (user_id) values ($1)', [admin])
  srd = await pack('srd-5-2-1', [
    ...srdClasses.classes.map((e) => ({ kind: 'class', ...e })),
    ...srdOrigins.backgrounds.map((e) => ({ kind: 'background', ...e })),
    ...kitRefs().map(itemEntry),
  ])
  // A custom pack's class that declares a fortune: it never reaches a purse.
  homebrew = await pack('table-homebrew', [
    {
      kind: 'class',
      key: 'warlord',
      name_en: 'Warlord',
      name_es: 'Señor de la guerra',
      data: {
        index: {
          hitDie: 10,
          start: { options: [{ id: 'A', gold: 99999, items: [] }] },
        },
      },
    },
  ])
  await asUser(otherDm)
  other = await scalar<string>('select public.create_campaign($1) result', ['Elsewhere'])
  await asUser(dm)
  c = await scalar<string>('select public.create_campaign($1) result', ['Market day'])
  bare = await scalar<string>('select public.create_campaign($1) result', ['No items'])
  await db.query('select public.set_campaign_content($1, $2, $3, true)', [c, homebrew, 'classes'])
  await db.query('select public.set_campaign_content($1, $2, $3, false)', [bare, srd, 'items'])
  for (const who of [player, peer, lapsed]) await join(c, dm, who)
  await join(bare, dm, player)
  await asSystem()
  await db.query(
    'update public.campaign_members set active = false where campaign_id = $1 and user_id = $2',
    [c, lapsed],
  )
  // The DM hid the parchment and archived the book of the storeroom.
  await db.query(
    "insert into public.campaign_content_hidden(campaign_id, pack_id, category, kind, key) values ($1,$2,'items','item','parchment')",
    [c, srd],
  )
  await db.query(
    "insert into public.item_definitions(campaign_id, name, category, origin, basic_key, archived) values ($1, 'Book', 'gear', 'srd', 'book', true)",
    [c],
  )
  arin = await character(player, 'Arin')
  bea = await character(peer, 'Bea')
  await sheet(arin, 'fighter', 'soldier')
  await sheet(bea, 'fighter', 'acolyte')
}, 240000)
afterAll(() => db.close())

describe('who may preview, claim and undo', () => {
  it('refuses anon every function and keeps the table closed', async () => {
    await asAnon()
    for (const sql of [
      'select public.preview_starting_kit($1, null, null)',
      'select public.claim_starting_kit($1, null, null, null)',
      'select public.undo_starting_kit($1, null, null)',
      'select public.starting_kit_status($1, null)',
    ])
      await expect(db.query(sql, [c])).rejects.toThrow(/permission denied/)
    await asUser(player)
    await expect(db.query('select * from public.starting_kits')).rejects.toThrow(
      /permission denied/,
    )
    await asSystem()
    for (const fn of [
      'private.pack_item_definition(uuid,text)',
      'private.equip_stack(uuid,uuid,text,uuid)',
      'private.starting_kit_entry(uuid,text,text)',
      'private.starting_kit_option(jsonb,text,jsonb)',
      'private.starting_kit_ready(uuid,text[])',
      'private.starting_kit_view(jsonb,text[])',
      'private.starting_kit_block(uuid,uuid)',
    ])
      for (const role of ['anon', 'authenticated'])
        expect(
          await scalar(`select has_function_privilege('${role}', '${fn}', 'execute') result`),
        ).toBe(false)
  })

  it('refuses outsiders, inactive members, the DM of another campaign and another Player', async () => {
    for (const who of [outsider, lapsed, otherDm]) {
      await expect(preview(who, c, 'fighter', 'soldier')).rejects.toThrow('Forbidden')
      await expect(claim(who, c, arin, choice('A', 'A'))).rejects.toThrow('Forbidden')
      await expect(undo(who, c, arin)).rejects.toThrow('Forbidden')
    }
    await expect(claim(peer, c, arin, choice('A', 'A'))).rejects.toThrow('Forbidden')
    // The other campaign's DM naming their own campaign with this character.
    await expect(claim(otherDm, other, arin, choice('A', 'A'))).rejects.toThrow(
      'Character unavailable',
    )
    await expect(undo(player, c, arin)).rejects.toThrow('Forbidden')
  })
})

describe('previewing a kit', () => {
  it('lists the options with what this campaign can give', async () => {
    const view = await preview(player, c, 'fighter', 'soldier')
    expect(view.class!.options.map((o) => [o.id, o.gold])).toEqual(
      fighterKit.options.map((o) => [o.id, o.gold]),
    )
    const b = view.class!.options.find((o) => o.id === 'B')!
    expect(b.items.find((l) => l.id === 'quiver')!.available).toBe(false)
    expect(b.items.find((l) => l.id === 'studdedLeather')).toMatchObject({
      equip: 'body',
      available: true,
    })
    const games = view.background!.options[0]!.items.find((l) => l.id === 'gamingSet')!
    expect(games.available).toBe(true)
    expect(games.available_refs).toEqual([
      'gamingSetDice',
      'gamingSetPlayingCards',
      'gamingSetThreeDragonAnte',
    ])
    const acolyte = await preview(player, c, null, 'acolyte')
    expect(acolyte.class).toBeNull()
    const lines = acolyte.background!.options[0]!.items
    expect(lines.filter((l) => !l.available).map((l) => l.id)).toEqual(['book', 'parchment'])
  })

  it('reads only the base pack: a custom class and unknown keys bring nothing', async () => {
    const ref = homebrew.replace(/-/g, '').slice(0, 8)
    expect(await preview(player, c, `${ref}--warlord`, 'nobody')).toEqual({
      class: null,
      background: null,
      names: {},
    })
    expect((await preview(player, c, 'warlord', null)).class).toBeNull()
  })

  it('names every listed reference in both languages, and nothing else', async () => {
    const view = await preview(player, c, 'ranger', 'soldier')
    const listed = listedRefs(view)
    // The choice line's members are listed, the unavailable one included.
    for (const ref of ['gamingSetDice', 'gamingSetDragonchess', 'studdedLeather', 'quiver'])
      expect(listed.has(ref)).toBe(true)
    // Named: every listed reference the base pack offers; quiver and the dragonchess set are in no
    // pack, so they stay unnamed.
    const named = [...listed].filter((ref) => !notInPack.has(ref)).sort()
    expect(Object.keys(view.names).sort()).toEqual(named)
    for (const ref of named) expect(view.names[ref]).toEqual({ en: ref, es: `${ref} (es)` })
    // Names only: no price, description or other field of the item.
    expect(new Set(Object.values(view.names).flatMap((n) => Object.keys(n)))).toEqual(
      new Set(['en', 'es']),
    )
    // The DM: same names. A hidden item is not named; an archived storeroom item keeps its pack name.
    expect((await preview(dm, c, 'ranger', 'soldier')).names).toEqual(view.names)
    const acolyte = await preview(player, c, null, 'acolyte')
    expect(listedRefs(acolyte).has('parchment')).toBe(true)
    expect(acolyte.names.parchment).toBeUndefined()
    expect(acolyte.names.book).toEqual({ en: 'book', es: 'book (es)' })
    expect(acolyte.names.chainMail).toBeUndefined()
    // A campaign without the base pack's items names nothing.
    expect((await preview(player, bare, 'ranger', 'soldier')).names).toEqual({})
  })
})

let arinKit: Claimed
describe('claiming a kit', () => {
  it('gives the items, equips armour and weapon, recomputes AC and journals the gold', async () => {
    const request: string = randomUUID()
    arinKit = await claim(player, c, arin, choice('A', 'A'), request)
    const gold = goldOf(fighterKit, 'A') + goldOf(soldierKit, 'A')
    expect(arinKit).toMatchObject({
      kit_id: request,
      status: 'granted',
      class_option: 'A',
      background_option: 'A',
      gold,
      armor_class: 16,
    })
    expect(arinKit.missing).toEqual([{ side: 'background', line: 'quiver', ref: 'quiver', qty: 1 }])
    expect(arinKit.items.filter((i) => i.equipped).map((i) => i.ref)).toEqual([
      'chainMail',
      'greatsword',
    ])
    expect(await armorClass(arin)).toBe(16)
    expect(await goldNow(arin)).toBe(gold)
    const held = await holdings(arin)
    expect(new Set(held.map((h) => h.source))).toEqual(new Set(['player']))
    expect(held.find((h) => h.basic_key === 'javelin')!.quantity).toBe(8)
    expect(held.find((h) => h.basic_key === 'chainMail')!.equipped_slot).toBe('body')
    expect(held.find((h) => h.basic_key === 'gamingSetDice')!.quantity).toBe(1)
    const journal = await rows<{ kind: string; delta: string; group_id: string; reason: string }>(
      'select kind, delta, group_id, reason from public.gold_movements where character_id = $1',
      [arin],
    )
    expect(journal).toEqual([
      { kind: 'starting', delta: `${gold}.00`, group_id: request, reason: 'Guerrero · Soldado' },
    ])
    const events = await rows<{ kind: string; n: number }>(
      'select kind, count(*)::int n from public.inventory_events where character_id = $1 and kit_id = $2 group by kind order by kind',
      [arin, request],
    )
    expect(events).toEqual([
      { kind: 'equip', n: 2 },
      { kind: 'grant', n: arinKit.items.length },
    ])
    expect(
      Number(
        (
          await rows<{ n: number }>(
            'select count(*)::int n from public.inventory_events where character_id = $1 and kit_id is null',
            [arin],
          )
        )[0]!.n,
      ),
    ).toBe(0)
    // The Player reads the label of their own ledger.
    await asUser(player)
    expect(
      (
        await db.query('select kit_id from public.inventory_events where character_id = $1', [arin])
      ).rows.every((r) => (r as Json).kit_id === request),
    ).toBe(true)
  })

  it('replays the same request, refuses another payload and a second kit', async () => {
    expect(await claim(player, c, arin, choice('A', 'A'), arinKit.kit_id)).toEqual(arinKit)
    await expect(claim(player, c, arin, choice('C', 'B'), arinKit.kit_id)).rejects.toThrow(
      'Request mismatch',
    )
    await expect(claim(peer, c, bea, choice('A', 'A'), arinKit.kit_id)).rejects.toThrow(
      'Request mismatch',
    )
    await expect(claim(player, c, arin, choice('C', 'B'))).rejects.toThrow('Already granted')
    // Changing the class afterwards gives nothing more.
    await sheet(arin, 'wizard', 'sage')
    await expect(claim(player, c, arin, choice('B', 'B'))).rejects.toThrow('Already granted')
    expect(await goldNow(arin)).toBe(arinKit.gold)
    await sheet(arin, 'fighter', 'soldier')
  })

  it('keeps the class and background the kit was read from, for the Player only', async () => {
    await expect(saveSheet(player, arin, (b) => ({ ...b, classKey: 'wizard' }))).rejects.toThrow(
      'Starting kit granted',
    )
    await expect(saveSheet(player, arin, (b) => ({ ...b, backgroundKey: 'sage' }))).rejects.toThrow(
      'Starting kit granted',
    )
    // The rest of the build still saves.
    await saveSheet(player, arin, (b) => ({ ...b, notes: 'A scar over the eye' }))
    await saveSheet(dm, arin, (b) => ({ ...b, classKey: 'wizard' }))
    expect(await buildOf(arin)).toMatchObject({ classKey: 'wizard', notes: 'A scar over the eye' })
    await saveSheet(dm, arin, (b) => ({ ...b, classKey: 'fighter' }))
    expect(await goldNow(arin)).toBe(arinKit.gold)
  })

  it('refuses a tampered choice and keeps the picks inside their line', async () => {
    for (const bad of [
      choice('D', 'A'),
      choice(null, 'A'),
      { ...choice('A', 'A'), gold: 9999 },
      { ...choice('A', 'A'), items: [{ ref: 'chainMail', qty: 99 }] },
      choice('A', 'A', { background: { holySymbol: 'longsword' } }),
      choice('A', 'A', { background: { book: 'longsword' } }),
      choice('A', 'A', { holySymbol: 'holySymbolEmblem' }),
      choice('A', 'A', { background: { holySymbol: 7 } }),
    ])
      await expect(claim(peer, c, bea, bad)).rejects.toThrow('Invalid request')
    await asSystem()
    expect(await goldNow(bea)).toBe(0)
  })

  it('skips archived, hidden and unknown items and honours a pick', async () => {
    const kit = await claim(
      peer,
      c,
      bea,
      choice('B', 'A', { background: { holySymbol: 'holySymbolEmblem' } }),
    )
    expect(kit.missing.map((m) => `${m.side}:${m.ref}`).sort()).toEqual([
      'background:book',
      'background:parchment',
      'class:quiver',
    ])
    expect(kit.items.find((i) => i.line === 'holySymbol')!.ref).toBe('holySymbolEmblem')
    expect(kit.items.filter((i) => i.equipped).map((i) => i.ref)).toEqual([
      'studdedLeather',
      'scimitar',
    ])
    // Studded leather 12 + Dex 2.
    expect(kit.armor_class).toBe(14)
    const book = await rows<{ archived: boolean }>(
      "select archived from public.item_definitions where campaign_id = $1 and basic_key = 'book'",
      [c],
    )
    expect(book).toEqual([{ archived: true }])
    expect(
      await rows(
        "select 1 from public.item_definitions where campaign_id = $1 and basic_key in ('parchment', 'quiver')",
        [c],
      ),
    ).toEqual([])
  })

  it('gives gold only where the campaign has no item pack', async () => {
    const cara = await character(player, 'Cara', bare)
    await sheet(cara, 'fighter', 'soldier')
    const view = await preview(player, bare, 'fighter', 'soldier')
    expect(view.class!.options[0]!.items.every((l) => !l.available)).toBe(true)
    const kit = await claim(player, bare, cara, choice('A', 'A'))
    expect(kit.items).toEqual([])
    expect(kit.missing.length).toBe(
      fighterKit.options[0]!.items.length + soldierKit.options[0]!.items.length,
    )
    expect(kit.gold).toBe(goldOf(fighterKit, 'A') + goldOf(soldierKit, 'A'))
    expect(await goldNow(cara)).toBe(kit.gold)
  })

  it('never takes a kit from a custom pack class, however much gold it declares', async () => {
    const ref = homebrew.replace(/-/g, '').slice(0, 8)
    const dax = await character(peer, 'Dax')
    await sheet(dax, `${ref}--warlord`, 'custom')
    await expect(claim(peer, c, dax, choice('A', null))).rejects.toThrow('No starting kit')
    await sheet(dax, 'warlord', 'custom')
    await expect(claim(peer, c, dax, choice('A', null))).rejects.toThrow('No starting kit')
    await sheet(dax, `${ref}--warlord`, 'soldier')
    await expect(claim(peer, c, dax, choice('A', 'B'))).rejects.toThrow('Invalid request')
    const kit = await claim(peer, c, dax, choice(null, 'B'))
    expect(kit).toMatchObject({ gold: 50, class_option: null, background_option: 'B', items: [] })
    expect(await goldNow(dax)).toBe(50)
  })

  it('needs a complete sheet and an available character', async () => {
    const eli = await character(peer, 'Eli')
    await sheet(eli, 'fighter', 'soldier', false)
    await expect(claim(peer, c, eli, choice('C', 'B'))).rejects.toThrow('Sheet incomplete')
    await sheet(eli, 'fighter', 'soldier')
    await asUser(peer)
    await db.query('select public.archive_character($1, $2)', [c, eli])
    await expect(claim(peer, c, eli, choice('C', 'B'))).rejects.toThrow('Character unavailable')
  })
})

describe('the Player guards', () => {
  let fen: string
  it('refuses a character with history, which the DM can still equip', async () => {
    fen = await character(player, 'Fen')
    await sheet(fen, 'cleric', 'acolyte')
    // The DM brings a shield and puts it on before the kit.
    await asUser(dm)
    const taken = await scalar<{ item_id: string }>(
      'select public.take_pack_item($1,$2,$3,$4,1,$5) result',
      [c, fen, srd, 'shield', randomUUID()],
    )
    await db.query('select public.equip_item($1,$2,0,$3,$4)', [
      c,
      taken.item_id,
      'off_hand',
      randomUUID(),
    ])
    await expect(claim(player, c, fen, choice('A', 'A'))).rejects.toThrow('Not a new character')
    const kit = await claim(dm, c, fen, choice('A', 'A'))
    // The off hand was taken: the kit's shield stays packed. Chain shirt 13 + Dex 2 + shield 2.
    expect(kit.items.filter((i) => i.equipped).map((i) => i.ref)).toEqual(['chainShirt', 'mace'])
    expect(kit.armor_class).toBe(17)
    const shields = (await holdings(fen)).filter((h) => h.basic_key === 'shield')
    expect(shields.map((h) => [h.source, h.equipped_slot])).toEqual([
      ['player', null],
      ['dm', 'off_hand'],
    ])
  })

  it('counts four kits per Player and campaign, deleted and archived characters included', async () => {
    // Arin and Fen (given by the DM) count already.
    const gil = await character(player, 'Gil')
    await sheet(gil, 'fighter', 'soldier')
    await claim(player, c, gil, choice('C', 'B'))
    await asSystem()
    // No RPC deletes a character; its audit goes first, as a campaign deletion would take it.
    await db.query('delete from public.character_events where character_id = $1', [gil])
    await db.query('delete from public.characters where id = $1', [gil])
    expect(
      await rows('select character_id, owner_id from public.starting_kits where owner_id = $1', [
        player,
      ]),
    ).toContainEqual({ character_id: null, owner_id: player })
    const hal = await character(player, 'Hal')
    await sheet(hal, 'fighter', 'soldier')
    await claim(player, c, hal, choice('C', 'B'))
    await asUser(player)
    await db.query('select public.archive_character($1, $2)', [c, hal])
    const ivo = await character(player, 'Ivo')
    await sheet(ivo, 'fighter', 'soldier')
    await expect(claim(player, c, ivo, choice('C', 'B'))).rejects.toThrow('Starting kit limit')
    expect((await claim(dm, c, ivo, choice('C', 'B'))).gold).toBe(
      goldOf(fighterKit, 'C') + goldOf(soldierKit, 'B'),
    )
  })
})

describe('the economy', () => {
  it('keeps starting gold out of flows and out of undo_gold', async () => {
    await asUser(dm)
    const snapshot = await scalar<{ flows: { character_id: string }[]; characters: Json[] }>(
      'select public.get_economy_snapshot($1) result',
      [c],
    )
    expect(snapshot.flows.filter((f) => f.character_id === arin)).toEqual([])
    expect(snapshot.characters).toContainEqual(
      expect.objectContaining({ id: arin, gold: arinKit.gold }),
    )
    await expect(
      db.query('select public.undo_gold($1,$2,$3)', [c, arinKit.kit_id, randomUUID()]),
    ).rejects.toThrow('Invalid state')
    // Clients released before this kind read it as a hand adjustment; the current one opts in.
    const journal = async (sql: string) =>
      (await scalar<{ movements: { kind: string; group_id: string }[] }>(sql, [c, arin])).movements
    expect(
      (await journal('select public.list_gold_movements($1, $2, null, 40) result')).map((m) => [
        m.kind,
        m.group_id,
      ]),
    ).toEqual([['manual', arinKit.kit_id]])
    expect(
      (await journal('select public.list_gold_movements($1, $2, null, 40, true) result')).map(
        (m) => [m.kind, m.group_id],
      ),
    ).toEqual([['starting', arinKit.kit_id]])
  })
})

describe('undoing a kit', () => {
  it('takes back what is left, unequips, and reports what was spent', async () => {
    // Arin threw three javelins and spent 10 gp.
    await asSystem()
    const javelins = (
      await rows<{ id: string; revision: number }>(
        "select i.id, i.revision from public.inventory_items i join public.item_definitions d on d.id = i.definition_id where i.character_id = $1 and d.basic_key = 'javelin'",
        [arin],
      )
    )[0]!
    await asUser(player)
    await db.query('select public.remove_item($1,$2,$3,3,$4)', [
      c,
      javelins.id,
      javelins.revision,
      randomUUID(),
    ])
    const purse = (
      await rows<{ revision: number }>(
        'select revision from public.character_resources where character_id = $1',
        [arin],
      )
    )[0]!
    await asUser(dm)
    await db.query('select public.set_character_resources($1,$2,$3,$4,0,0,0,$5)', [
      c,
      arin,
      purse.revision,
      arinKit.gold - 10,
      randomUUID(),
    ])
    const request: string = randomUUID()
    const result = await undo(dm, c, arin, request)
    const javelinDef = arinKit.items.find((i) => i.ref === 'javelin')!.definition_id
    expect(result).toMatchObject({
      kit_id: arinKit.kit_id,
      gold_back: arinKit.gold - 10,
      gold_short: 10,
    })
    expect(result.items_gone).toEqual([{ definition_id: javelinDef, qty: 3 }])
    expect(result.items_back).toContainEqual({ definition_id: javelinDef, qty: 5 })
    expect(result.items_back.length).toBe(arinKit.items.length)
    expect(await holdings(arin)).toEqual([])
    expect(await goldNow(arin)).toBe(0)
    expect(await armorClass(arin)).toBe(12)
    const undoEvents = await rows<{ kind: string; n: number; linked: number }>(
      "select kind, count(*)::int n, count(undo_of)::int linked from public.inventory_events where character_id = $1 and kit_id = $2 and kind in ('undo', 'unequip') group by kind order by kind",
      [arin, arinKit.kit_id],
    )
    expect(undoEvents).toEqual([
      { kind: 'undo', n: arinKit.items.length, linked: arinKit.items.length },
      { kind: 'unequip', n: 2, linked: 0 },
    ])
    expect(
      await rows(
        'select kind, delta, reverses_group from public.gold_movements where character_id = $1 and group_id = $2',
        [arin, request],
      ),
    ).toEqual([
      { kind: 'undo', delta: `${-(arinKit.gold - 10)}.00`, reverses_group: arinKit.kit_id },
    ])
    // Replayed, then refused once done.
    expect(await undo(dm, c, arin, request)).toEqual(result)
    await expect(undo(dm, c, arin)).rejects.toThrow('Already undone')
    await expect(undo(dm, c, bea, request)).rejects.toThrow('Request mismatch')
    // The undo stays out of the flows too.
    await asUser(dm)
    const snapshot = await scalar<{ flows: Json[] }>(
      'select public.get_economy_snapshot($1) result',
      [c],
    )
    // Only the 10 gp the DM took by hand remain.
    expect(snapshot.flows.filter((f) => f.character_id === arin)).toEqual([
      { character_id: arin, kind: 'manual', gold_in: 0, gold_out: 10, count: 1 },
    ])
  })

  it('lets only the DM give the kit again', async () => {
    // With the kit undone the Player may change the class again.
    await saveSheet(player, arin, (b) => ({ ...b, classKey: 'wizard' }))
    await saveSheet(player, arin, (b) => ({ ...b, classKey: 'fighter' }))
    await expect(claim(player, c, arin, choice('A', 'A'))).rejects.toThrow('Already granted')
    const again = await claim(dm, c, arin, choice('C', 'B'))
    expect(again.gold).toBe(goldOf(fighterKit, 'C') + goldOf(soldierKit, 'B'))
    expect(
      await rows(
        'select status from public.starting_kits where character_id = $1 order by granted_at',
        [arin],
      ),
    ).toEqual([{ status: 'undone' }, { status: 'granted' }])
    await expect(undo(dm, c, randomUUID())).rejects.toThrow('Invalid request')
  })
})

describe('kit stacks', () => {
  let beaItems: Claimed['items']
  const beaItem = (ref: string) => beaItems.find((i) => i.ref === ref)!
  const stackRevision = async (id: string) =>
    (
      await rows<{ revision: number }>(
        'select revision from public.inventory_items where id = $1',
        [id],
      )
    )[0]!.revision

  it('are never sold, never feed rations and stay player stacks through a trade', async () => {
    beaItems = (
      await rows<{ items: Claimed['items'] }>(
        "select items from public.starting_kits where character_id = $1 and status = 'granted'",
        [bea],
      )
    )[0]!.items
    await asUser(dm)
    const market = await scalar<string>('select public.save_shop($1,null,null,$2,$3) result', [
      c,
      JSON.stringify({ name: 'Market', visibility: 'party', mode: 'auto', resale_percent: 50 }),
      randomUUID(),
    ])
    await asUser(peer)
    await expect(
      db.query('select public.sell_to_shop($1,$2,$3,$4,$5,$6)', [
        c,
        market,
        bea,
        JSON.stringify([{ definition_id: beaItem('shortsword').definition_id, quantity: 1 }]),
        '',
        randomUUID(),
      ]),
    ).rejects.toThrow('Insufficient items')
    const pack = beaItem('dungeoneersPack').item_id
    const revision = await stackRevision(pack)
    await asUser(peer)
    await db.query('select public.use_item($1,$2,$3,1,$4)', [c, pack, revision, randomUUID()])
    expect(
      await rows(
        'select rations, water_units from public.character_resources where character_id = $1',
        [bea],
      ),
    ).toEqual([{ rations: 0, water_units: 0 }])
    // Bea hands her robe to Arin.
    await asUser(peer)
    const { trade_id: trade } = await scalar<{ trade_id: string }>(
      'select public.invite_trade($1,$2,$3,$4) result',
      [c, bea, arin, randomUUID()],
    )
    await asUser(player)
    await db.query('select public.respond_trade_invite($1,$2,true,$3)', [c, trade, randomUUID()])
    await asUser(peer)
    await db.query('select public.set_trade_offer($1,$2,$3,1,$4,0,$5)', [
      c,
      trade,
      bea,
      JSON.stringify([{ item_id: beaItem('robe').item_id, quantity: 1 }]),
      randomUUID(),
    ])
    await db.query('select public.confirm_trade($1,$2,$3,2,$4)', [c, trade, bea, randomUUID()])
    await asUser(player)
    expect(
      await scalar<{ status: string }>('select public.confirm_trade($1,$2,$3,2,$4) result', [
        c,
        trade,
        arin,
        randomUUID(),
      ]),
    ).toMatchObject({ status: 'completed' })
    expect((await holdings(arin)).filter((h) => h.basic_key === 'robe')).toEqual([
      { basic_key: 'robe', quantity: 1, equipped_slot: null, source: 'player' },
    ])
  })

  it('takes back only the units that came from the kit', async () => {
    // Bea adds a second studded leather herself, beside the one the kit put on.
    await asUser(peer)
    await db.query('select public.grant_item($1,$2,$3,1,$4)', [
      c,
      bea,
      beaItem('studdedLeather').definition_id,
      randomUUID(),
    ])
    const result = await undo(dm, c, bea)
    expect(result.items_gone).toEqual(
      expect.arrayContaining([
        { definition_id: beaItem('robe').definition_id, qty: 1 },
        { definition_id: beaItem('dungeoneersPack').definition_id, qty: 1 },
      ]),
    )
    expect(result.items_gone.length).toBe(2)
    expect(result.items_back).toContainEqual({
      definition_id: beaItem('studdedLeather').definition_id,
      qty: 1,
    })
    expect(await holdings(bea)).toEqual([
      { basic_key: 'studdedLeather', quantity: 1, equipped_slot: null, source: 'player' },
    ])
    expect(await armorClass(bea)).toBe(12)
  })
})

type Status = {
  status: 'none' | 'granted' | 'undone'
  kit_id: string | null
  granted_at: string | null
  gold: number | null
  can_claim: boolean
  blocked: string | null
  can_undo: boolean
}
const statusOf = (who: string, campaign: string, target: string) =>
  asUser(who).then(() =>
    scalar<Status>('select public.starting_kit_status($1,$2) result', [campaign, target]),
  )

describe('the kit status', () => {
  // A table of its own, so the counts the other tests read stay as they are.
  let host: string, hero: string, mate: string, table: string, lia: string
  /** Reads the status, then claims: the claim succeeds exactly when the status said it could. */
  async function parity(who: string, target: string, expected: Partial<Status>, refusal?: string) {
    const before = await statusOf(who, table, target)
    expect(before).toMatchObject(expected)
    const outcome = await claim(who, table, target, choice('A', 'A')).then(
      () => 'claimed',
      (error: Error) => error.message,
    )
    expect(outcome === 'claimed').toBe(before.can_claim)
    if (refusal) expect(outcome).toContain(refusal)
    return before
  }
  const fresh = async (name: string, cls = 'fighter', background = 'soldier', complete = true) => {
    const id = await character(hero, name, table)
    await sheet(id, cls, background, complete)
    return id
  }
  const open = { status: 'none', kit_id: null, gold: null, can_undo: false } as const

  it('is read by the owner and the DM only, and never names an unknown character', async () => {
    host = await user('host')
    hero = await user('hero')
    mate = await user('mate')
    await asUser(host)
    table = await scalar<string>('select public.create_campaign($1) result', ['Status table'])
    await join(table, host, hero)
    await join(table, host, mate)
    const mine = (lia = await fresh('Lia'))
    expect(await statusOf(hero, table, mine)).toEqual({
      ...open,
      granted_at: null,
      can_claim: true,
      blocked: null,
    })
    for (const who of [outsider, mate, otherDm, dm])
      await expect(statusOf(who, table, mine)).rejects.toThrow('Forbidden')
    // An unknown character, and a character of another campaign, read the same as a refusal.
    await expect(statusOf(host, table, randomUUID())).rejects.toThrow('Forbidden')
    await expect(statusOf(host, table, bea)).rejects.toThrow('Forbidden')
    await expect(statusOf(dm, c, mine)).rejects.toThrow('Forbidden')
    await asAnon()
    await expect(
      db.query('select public.starting_kit_status($1,$2)', [table, mine]),
    ).rejects.toThrow(/permission denied/)
  })

  it('tells none, granted and undone, and only the DM may undo', async () => {
    const kai = await fresh('Kai')
    await parity(hero, kai, { ...open, can_claim: true, blocked: null })
    const granted = await statusOf(hero, table, kai)
    const row = (
      await rows<{ id: string; gold: string }>(
        'select id, gold from public.starting_kits where character_id = $1',
        [kai],
      )
    )[0]!
    expect(granted).toMatchObject({
      status: 'granted',
      kit_id: row.id,
      gold: Number(row.gold),
      can_claim: false,
      blocked: null,
      can_undo: false,
    })
    expect(Object.keys(granted).sort()).toEqual(
      ['blocked', 'can_claim', 'can_undo', 'gold', 'granted_at', 'kit_id', 'status'].sort(),
    )
    expect(granted.granted_at).not.toBeNull()
    // The kit in force: a second claim is refused for both, the DM may undo.
    await parity(hero, kai, { status: 'granted', can_claim: false }, 'Already granted')
    await parity(
      host,
      kai,
      { status: 'granted', can_claim: false, can_undo: true },
      'Already granted',
    )
    await undo(host, table, kai)
    // After the undo the Player is stopped; the DM can give it again.
    await parity(
      hero,
      kai,
      { status: 'undone', kit_id: row.id, can_claim: false, blocked: 'undone', can_undo: false },
      'Already granted',
    )
    await parity(host, kai, { status: 'undone', can_claim: true, blocked: null, can_undo: false })
    expect(await statusOf(host, table, kai)).toMatchObject({ status: 'granted', can_undo: true })
  })

  it('names the guard that stops the Player, which the DM skips where the claim does', async () => {
    const draft = await fresh('Mo', 'fighter', 'soldier', false)
    for (const who of [hero, host])
      await parity(who, draft, { can_claim: false, blocked: 'incomplete' }, 'Sheet incomplete')
    const nobody = await fresh('Ned', 'nobody', 'nowhere')
    for (const who of [hero, host])
      await parity(who, nobody, { can_claim: false, blocked: 'no-kit' }, 'No starting kit')
    // Archived comes first, for both; archiving also makes room for the next characters.
    await asUser(hero)
    for (const done of [draft, nobody])
      await db.query('select public.archive_character($1, $2)', [table, done])
    for (const who of [hero, host])
      await parity(who, draft, { can_claim: false, blocked: 'archived' }, 'Character unavailable')
    // The DM gave this character a shield first: history, for the Player only.
    const used = await fresh('Ola')
    await asUser(host)
    await db.query('select public.take_pack_item($1,$2,$3,$4,1,$5)', [
      table,
      used,
      srd,
      'shield',
      randomUUID(),
    ])
    await parity(
      hero,
      used,
      { ...open, can_claim: false, blocked: 'history' },
      'Not a new character',
    )
    await parity(host, used, { ...open, can_claim: true, blocked: null })
    // Kai (two kits) and Ola count three; a fourth fills the cap.
    await parity(hero, lia, { can_claim: true })
    const late = await fresh('Quin')
    await parity(hero, late, { ...open, can_claim: false, blocked: 'limit' }, 'Starting kit limit')
    await parity(host, late, { ...open, can_claim: true, blocked: null })
    // Archived outranks a granted kit too.
    await asUser(hero)
    await db.query('select public.archive_character($1, $2)', [table, late])
    for (const who of [hero, host])
      await parity(
        who,
        late,
        { status: 'granted', can_claim: false, blocked: 'archived' },
        'Character unavailable',
      )
  })
})

describe('the pinned version and the caps', () => {
  it('reads the version the campaign pins, and refuses a kit over the caps', async () => {
    // The base pack publishes a fighter whose option C carries more than the cap.
    const fighter = srdClasses.classes.find((e) => e.key === 'fighter')!
    const greedy = structuredClone(fighter) as Entry
    ;(greedy.data.index.start as Start).options[2]!.gold = 5000
    // An item only that option lists: it must not be named either.
    ;(greedy.data.index.start as Start).options[2]!.items = [{ id: 'mace', ref: 'mace', qty: 1 }]
    await asSystem()
    const version = await scalar<number>(
      'select version result from public.content_packs where id = $1',
      [srd],
    )
    const saved = (
      await rows<{ id: string; revision: number }>(
        "select id, revision from public.content_entries where pack_id = $1 and kind = 'class' and key = 'fighter'",
        [srd],
      )
    )[0]!
    await asUser(admin)
    await db.query('select public.save_content_entry($1, $2, $3, $4, $5)', [
      srd,
      saved.id,
      saved.revision,
      JSON.stringify({ kind: 'class', ...greedy }),
      randomUUID(),
    ])
    await db.query('select public.publish_content_pack($1, $2, $3)', [srd, version, randomUUID()])
    const jon = await character(peer, 'Jon')
    await sheet(jon, 'fighter', 'soldier')
    // Still pinned at the previous version.
    expect((await preview(peer, c, 'fighter', null)).class!.options.map((o) => o.gold)).toEqual(
      fighterKit.options.map((o) => o.gold),
    )
    await asUser(dm)
    await db.query('select public.update_campaign_content($1, $2, $3, $4)', [
      c,
      srd,
      'classes',
      version + 1,
    ])
    const capped = await preview(peer, c, 'fighter', null)
    expect(capped.class!.options.map((o) => o.id)).toEqual(['A', 'B'])
    // Only the references of the options shown are named, not those of the one left out.
    const shown = listedRefs(capped)
    expect(shown.has('mace')).toBe(false)
    expect(capped.names.mace).toBeUndefined()
    expect(Object.keys(capped.names).every((ref) => shown.has(ref))).toBe(true)
    expect(capped.names.greatsword).toEqual({ en: 'greatsword', es: 'greatsword (es)' })
    await expect(claim(peer, c, jon, choice('C', 'B'))).rejects.toThrow('Invalid kit')
    expect(await goldNow(jon)).toBe(0)
  })
})

describe('PRE and account deletion', () => {
  it('has the functions in PRE, closed to anon', async () => {
    await asSystem()
    for (const fn of [
      'pre.preview_starting_kit(uuid,text,text)',
      'pre.claim_starting_kit(uuid,uuid,jsonb,uuid)',
      'pre.undo_starting_kit(uuid,uuid,uuid)',
      'pre.starting_kit_status(uuid,uuid)',
    ]) {
      expect(await scalar(`select to_regprocedure('${fn}') is not null result`)).toBe(true)
      expect(await scalar(`select has_function_privilege('anon', '${fn}', 'execute') result`)).toBe(
        false,
      )
      expect(
        await scalar(`select has_function_privilege('authenticated', '${fn}', 'execute') result`),
      ).toBe(true)
    }
    expect(await scalar("select to_regclass('pre.starting_kits') is not null result")).toBe(true)
    expect(
      await scalar(
        "select pg_get_functiondef('pre_private.move_gold(uuid,uuid,numeric,text,jsonb)'::regprocedure) like '%''starting''%' result",
      ),
    ).toBe(true)
    expect(
      await scalar(
        "select pg_get_functiondef('pre.claim_starting_kit(uuid,uuid,jsonb,uuid)'::regprocedure) like '%public.%' result",
      ),
    ).toBe(false)
    for (const env of ['public', 'pre']) {
      expect(
        await scalar(
          `select pg_get_functiondef('${env}.get_economy_snapshot(uuid,timestamptz)'::regprocedure) like '%g.kind <> ''starting''%' result`,
        ),
      ).toBe(true)
      expect(
        await scalar(
          `select pg_get_functiondef('${env}.delete_my_account(text,uuid)'::regprocedure) like '%${env}.starting_kits set granted_by = null%' result`,
        ),
      ).toBe(true)
      for (const fn of [
        'save_character_sheet(uuid,uuid,bigint,integer,integer,integer,jsonb,boolean,uuid)',
        'apply_level_up(uuid,uuid,bigint,integer,integer,jsonb,uuid)',
      ])
        expect(
          await scalar(
            `select pg_get_functiondef('${env}.${fn}'::regprocedure) like '%${env}.starting_kits k%Starting kit granted%' result`,
          ),
        ).toBe(true)
    }
  })

  it('exports the kits an account owns, gave or undid', async () => {
    type Exported = { id: string; owner: boolean; granted_by_you: boolean; undone_by_you: boolean }
    await asUser(player)
    const mine = (
      await scalar<{ starting_kits: Exported[] }>('select public.export_my_data() result')
    ).starting_kits
    expect(mine.length).toBe(7)
    expect(mine.every((k) => k.owner)).toBe(true)
    await asUser(dm)
    const given = (
      await scalar<{ starting_kits: Exported[] }>('select public.export_my_data() result')
    ).starting_kits
    expect(given.find((k) => k.id === arinKit.kit_id)).toMatchObject({
      owner: false,
      granted_by_you: false,
      undone_by_you: true,
    })
    expect(given.filter((k) => k.granted_by_you).length).toBe(3)
  })

  it('names the items in the PRE preview too, for members only', async () => {
    await asSystem()
    expect(
      await scalar(
        "select pg_get_functiondef('pre.preview_starting_kit(uuid,text,text)'::regprocedure) like '%pre_private.takeable_pack_items%''names''%' result",
      ),
    ).toBe(true)
    expect(
      await scalar(
        "select pg_get_functiondef('pre.preview_starting_kit(uuid,text,text)'::regprocedure) ~ '\\m(public|private)\\.' result",
      ),
    ).toBe(false)
    await asUser(otherDm)
    const table = await scalar<string>('select pre.create_campaign($1) result', ['Pre names'])
    // PRE was copied before the base pack existed: same shape, nothing to show.
    expect(
      await scalar('select pre.preview_starting_kit($1, $2, $3) result', [
        table,
        'ranger',
        'soldier',
      ]),
    ).toEqual({ class: null, background: null, names: {} })
    for (const who of [outsider, dm]) {
      await asUser(who)
      await expect(
        db.query('select pre.preview_starting_kit($1, $2, $3)', [table, 'ranger', 'soldier']),
      ).rejects.toThrow('Forbidden')
    }
    await asAnon()
    await expect(
      db.query('select pre.preview_starting_kit($1, null, null)', [table]),
    ).rejects.toThrow(/permission denied/)
  })

  it('reads the kit status in PRE through the same guards as the PRE claim', async () => {
    await asSystem()
    for (const fn of [
      'pre.claim_starting_kit(uuid,uuid,jsonb,uuid)',
      'pre.starting_kit_status(uuid,uuid)',
    ])
      expect(
        await scalar(
          `select pg_get_functiondef('${fn}'::regprocedure) ~ 'pre_private\\.starting_kit_block' and pg_get_functiondef('${fn}'::regprocedure) !~ '\\m(public|private)\\.' result`,
        ),
      ).toBe(true)
    for (const role of ['anon', 'authenticated'])
      expect(
        await scalar(
          `select has_function_privilege('${role}', 'pre_private.starting_kit_block(uuid,uuid)', 'execute') result`,
        ),
      ).toBe(false)
    await asUser(otherDm)
    const table = await scalar<string>('select pre.create_campaign($1) result', ['Pre status'])
    const invitation = await scalar<string>('select pre.invite_campaign_member($1,$2) result', [
      table,
      emails.get(outsider),
    ])
    await asUser(outsider)
    await db.query('select pre.respond_campaign_invitation($1, true)', [invitation])
    const own = await scalar<string>('select pre.create_own_character($1,$2,$3) result', [
      table,
      'Rey',
      randomUUID(),
    ])
    expect(await scalar('select pre.starting_kit_status($1, $2) result', [table, own])).toEqual({
      status: 'none',
      kit_id: null,
      granted_at: null,
      gold: null,
      can_claim: false,
      blocked: 'incomplete',
      can_undo: false,
    })
    // The production function knows nothing of a PRE campaign; a non-member is refused in PRE.
    await expect(
      db.query('select public.starting_kit_status($1, $2)', [table, own]),
    ).rejects.toThrow('Forbidden')
    await asUser(dm)
    await expect(db.query('select pre.starting_kit_status($1, $2)', [table, own])).rejects.toThrow(
      'Forbidden',
    )
  })

  it('keeps the four-kit count across a PRE account deletion', async () => {
    await asUser(dm)
    const table = await scalar<string>('select pre.create_campaign($1) result', ['Pre table'])
    const invitation = await scalar<string>('select pre.invite_campaign_member($1,$2) result', [
      table,
      emails.get(player),
    ])
    await asUser(player)
    await db.query('select pre.respond_campaign_invitation($1, true)', [invitation])
    const kai = await scalar<string>('select pre.create_own_character($1,$2,$3) result', [
      table,
      'Kai',
      randomUUID(),
    ])
    await asSystem()
    await db.query(
      "insert into pre.starting_kits (id, campaign_id, character_id, owner_id, choice, granted_by) values ($1, $2, $3, $4, '{}', $4)",
      [randomUUID(), table, kai, player],
    )
    const key = randomUUID()
    await asUser(player)
    await db.query('select pre.prepare_account_deletion($1)', [key])
    await db.query("select pre.delete_my_account('DELETE', $1)", [key])
    expect(
      await rows('select owner_id, granted_by from pre.starting_kits where campaign_id = $1', [
        table,
      ]),
    ).toEqual([{ owner_id: player, granted_by: null }])
  })

  it('lets an account go: its kits stay, without its id', async () => {
    await asSystem()
    await db.query('delete from auth.users where id = $1', [peer])
    expect(
      await rows(
        'select count(*)::int n from public.starting_kits where owner_id = $1 or granted_by = $1',
        [peer],
      ),
    ).toEqual([{ n: 0 }])
  })
})
