import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-260: who invites (F-011), the DM's name on a waiting request (RYT-253) and pack items whose
// reference starts with a digit (RYT-248). The data below exists before the migration, so what it
// leaves untouched is checked too.
type ClientItem = { key: string; name: { en: string; es: string } }
type Catalogue = { items: ClientItem[]; descriptions: Record<'en' | 'es', Record<string, string>> }
type StoreroomClient = {
  buildItemCatalogue: (parts: { pack: unknown; entries: unknown[] }[]) => Catalogue
  itemPacksSchema: { parse: (value: unknown) => { id: string; version: number }[] }
  itemPackEntriesSchema: { parse: (value: unknown) => { entries: unknown[] } }
  choiceRows: (catalogue: unknown, definitions: unknown[]) => { key: string }[]
  presetRows: (rows: { key: string }[], preset: 'basic') => { key: string }[]
  toImportItem: (item: ClientItem, language: 'es', descriptions: Catalogue['descriptions']) => Json
}
// Loaded at run time: src uses the '@' alias, which this project's type check does not resolve.
const feature = (name: string) => `@/features/${name}`
const load = (name: string): Promise<unknown> => import(feature(name))
const storeroomClient = async () =>
  Object.assign(
    {},
    await load('inventory/domain/pack-items'),
    await load('inventory/domain/pack-choice'),
    await load('inventory/domain/catalogue'),
  ) as StoreroomClient

const migration = '20270224120000_audit_defects.sql'
const db = new PGlite()
const schemas = ['public', 'pre'] as const
type Schema = (typeof schemas)[number]
type Json = Record<string, unknown>
const priv = (s: Schema) => (s === 'pre' ? 'pre_private' : 'private')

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
const rows = async <T = Json>(sql: string, args: unknown[] = []) =>
  (await db.query<T>(sql, args)).rows
const refused = (sql: string, args: unknown[], pattern: RegExp) =>
  expect(db.query(sql, args)).rejects.toThrow(pattern)

const emails = new Map<string, string>()
/** An account with an Auth full name and, when given, a Rytta username in the schemas that exist. */
async function user(label: string, username?: string, where: readonly Schema[] = schemas) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await asSystem()
  await db.query(
    'insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data, created_at) values ($1, $2, now(), $3, now())',
    [id, emails.get(id), JSON.stringify({ full_name: `Real ${label}` })],
  )
  if (username)
    for (const s of where)
      await db.query(`insert into ${s}.profiles(user_id, username) values ($1, $2)`, [id, username])
  return id
}
const item = (key: string, name: string) => ({
  kind: 'item',
  key,
  name_en: name,
  name_es: `${name} (es)`,
  data: {
    index: { category: 'gear', weightLb: 2, costCp: 150, properties: {} },
    en: { description: `${name} text` },
    es: { description: `${name} texto` },
  },
})
const refOf = (pack: string) => pack.replaceAll('-', '').slice(0, 8)
async function draftPack(slug: string) {
  return (
    await scalar<{ id: string }>('select public.save_content_pack(null, null, $1, $2) result', [
      JSON.stringify({ slug, title_en: slug, title_es: slug }),
      randomUUID(),
    ])
  ).id
}
/** A public pack; `first` asks for a reference that starts with a digit or with a letter. */
async function pack(slug: string, entries: Json[], first = /./) {
  await asUser(admin)
  let id = await draftPack(slug)
  // Pack ids are random and server-made: ten in sixteen start with a digit.
  for (let n = 0; !first.test(refOf(id)); n++) id = await draftPack(`${slug}-${n}`)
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
  await db.query("select public.set_content_pack_visibility($1, $2, 'public', $3)", [
    id,
    revision,
    randomUUID(),
  ])
  return id
}

const createCampaign = (s: Schema, name: string, basic: boolean) =>
  scalar<string>(
    `select ${s}.create_campaign_with_content($1, '', $2, null, null, $3, 'es', $4) result`,
    [name, JSON.stringify(chosen), basic, randomUUID()],
  )
const invite = (s: Schema, campaign: string, who: string) =>
  scalar<string>(`select ${s}.invite_campaign_member($1, $2) result`, [campaign, emails.get(who)])
async function join(s: Schema, campaign: string, by: string, who: string, role?: 'dm') {
  await asUser(by)
  const invitation = await invite(s, campaign, who)
  await asUser(who)
  await db.query(`select ${s}.respond_campaign_invitation($1, true)`, [invitation])
  if (!role) return
  await asUser(by)
  await db.query(`select ${s}.change_campaign_member($1, $2, $3)`, [campaign, who, role])
}
const take = (s: Schema, character: string, from: string, key: string, request = randomUUID()) =>
  scalar<{ definition_id: string; created: boolean; quantity: number }>(
    `select ${s}.take_pack_item($1, $2, $3, $4, 1, $5) result`,
    [c, character, from, key, request],
  )
const importItems = (s: Schema, items: Json[], update = false) =>
  scalar<{ created_count: number; updated_count: number; skipped_count: number }>(
    `select ${s}.import_basic_items($1, $2, $3, $4) result`,
    [c, JSON.stringify(items), randomUUID(), update],
  )
const countBasic = (s: Schema) =>
  scalar<number>(`select ${s}.count_basic_items($1) result`, [JSON.stringify(chosen)])
const storeroom = async (s: Schema, campaign: string) => {
  await asSystem()
  return rows<{ id: string; basic_key: string; archived: boolean; name: string }>(
    `select id, basic_key, archived, name from ${s}.item_definitions where campaign_id = $1 order by basic_key`,
    [campaign],
  )
}
/** What the storeroom's pack list reads: the campaign's packs through the client's own code. */
async function packList(s: Schema) {
  const client = await storeroomClient()
  const packs = client.itemPacksSchema.parse(
    await scalar(`select ${s}.get_campaign_item_packs($1) result`, [c]),
  )
  const parts = []
  for (const p of packs)
    parts.push({
      pack: p,
      entries: client.itemPackEntriesSchema.parse(
        await scalar(`select ${s}.get_campaign_item_pack($1, $2, $3) result`, [c, p.id, p.version]),
      ).entries,
    })
  return { client, catalogue: client.buildItemCatalogue(parts) }
}

const patched = (s: Schema) => [
  `${s}.import_basic_items(uuid,jsonb,uuid,boolean)`,
  `${priv(s)}.bring_basic_set(uuid,text)`,
  `${s}.count_basic_items(jsonb)`,
  `${priv(s)}.starting_kit_ready(uuid,text[])`,
  `${s}.claim_starting_kit(uuid,uuid,jsonb,uuid)`,
]
const listed = (s: Schema) => [`${s}.list_my_invitations()`, `${s}.my_join_requests()`]
const described = async () => {
  await asSystem()
  const result: Record<string, { def: string; acl: string }> = {}
  for (const signature of schemas.flatMap((s) => [...patched(s), ...listed(s)])) {
    const [row] = await rows<{ def: string; acl: string }>(
      `select pg_get_functiondef(p.oid) def,
          (select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a) acl
         from pg_proc p where p.oid = $1::regprocedure`,
      [signature],
    )
    result[signature] = row!
  }
  return result
}
const stored = async () => {
  await asSystem()
  const result: Record<string, Json[]> = {}
  for (const s of schemas)
    for (const table of ['item_definitions', 'inventory_items', 'campaign_invitations'])
      result[`${s}.${table}`] = await rows(
        `select to_jsonb(t) r from ${s}.${table} t order by t.id`,
      )
  return result
}

const srdDigitKey = '10-foot-pole'
const failedBefore: Record<string, string> = {}
let admin: string, dm: string, coDm: string, player: string, outsider: string, otherDm: string
let invited: string, srd: string, digitPack: string, letterPack: string
let digitKey: string, letterKey: string
let chosen: { pack: string; category: string }[]
let c: string, elsewhere: string, arin: string
let before: Awaited<ReturnType<typeof described>>, after: typeof before
let rowsBefore: Awaited<ReturnType<typeof stored>>, rowsAfter: typeof rowsBefore
let countedBefore: number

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

  admin = await user('admin', 'Overseer', ['public'])
  dm = await user('dm', 'Olga', ['public'])
  coDm = await user('codm')
  player = await user('player', 'Ana', ['public'])
  outsider = await user('outsider')
  otherDm = await user('otherdm', 'Winter', ['public'])
  invited = await user('invited')
  await asSystem()
  await db.query('insert into private.super_admins (user_id) values ($1)', [admin])
  srd = await pack('srd-5-2-1', [item('rope', 'Rope'), item(srdDigitKey, 'Pole')])
  digitPack = await pack(
    'digit',
    [item('moon-blade', 'Moon blade'), item('zeta', 'Zeta'), item('ember', 'Ember')],
    /^[0-9]/,
  )
  letterPack = await pack('letter', [item('sun-blade', 'Sun blade')], /^[a-f]/)
  digitKey = `${refOf(digitPack)}--moon-blade`
  letterKey = `${refOf(letterPack)}--sun-blade`
  chosen = [srd, digitPack, letterPack].map((p) => ({ pack: p, category: 'items' }))

  await asUser(otherDm)
  elsewhere = await createCampaign('public', 'Elsewhere', false)
  await asUser(dm)
  c = await createCampaign('public', 'Eryndor', false)
  await join('public', c, dm, coDm, 'dm')
  await join('public', c, dm, player)
  await asUser(dm)
  arin = await scalar<string>("select public.create_character($1, 'Arin') result", [c])
  await db.query('select public.assign_character($1, $2, $3)', [c, arin, player])
  await db.query('select public.set_players_take_pack_items($1, true)', [c])
  await invite('public', c, invited)
  // Stored and carried before the migration: both kinds of key the old rule allowed.
  await asUser(player)
  await take('public', arin, srd, 'rope')
  await take('public', arin, letterPack, 'sun-blade')
  await take('public', arin, digitPack, 'moon-blade').catch(
    (error: Error) => (failedBefore.take = error.message),
  )
  await asUser(dm)
  await importItems('public', [
    { key: digitKey, name: 'Moon blade', category: 'gear', weight_lb: 2, value_gp: 1.5 },
  ]).catch((error: Error) => (failedBefore.import = error.message))
  countedBefore = await countBasic('public')

  // A PRE copied before this migration receives it too.
  await asSystem()
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  before = await described()
  rowsBefore = await stored()
  await db.exec(readFileSync(`supabase/migrations/${migration}`, 'utf8'))
  after = await described()
  rowsAfter = await stored()
  for (const file of files.filter((f) => f > migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
}, 240000)
afterAll(() => db.close())

describe('the migration', () => {
  it('starts from the defect: a digit-first reference could not enter', () => {
    expect(failedBefore.take).toMatch(/item_definitions_basic_key_check/)
    expect(failedBefore.import).toMatch(/Invalid item 1/)
    // The rope and the sun blade; the pole and the three items of the digit pack were left out.
    expect(countedBefore).toBe(2)
  })

  it('writes no row: items, what characters carry and invitations stay as they were', () => {
    for (const s of schemas) {
      expect(rowsBefore[`${s}.item_definitions`]).toHaveLength(2)
      expect(rowsBefore[`${s}.inventory_items`]).toHaveLength(2)
    }
    expect(rowsAfter).toEqual(rowsBefore)
  })

  it('changes only the key pattern of the patched functions, and no grant', () => {
    const oldPattern = "'^[a-z][A-Za-z0-9_-]{0,79}$'"
    const newPattern = "'^[a-z0-9][A-Za-z0-9_-]{0,79}$'"
    for (const signature of schemas.flatMap(patched)) {
      expect(before[signature]!.def, signature).toContain(oldPattern)
      expect(after[signature]!.def, signature).toBe(
        before[signature]!.def.replace(oldPattern, () => newPattern),
      )
    }
    for (const signature of Object.keys(before))
      expect(after[signature]!.acl, signature).toBe(before[signature]!.acl)
  })

  it('carries no escape or invisible character that the transport could change', () => {
    const text = readFileSync(`supabase/migrations/${migration}`, 'utf8')
    expect(text).toMatch(/^[\n\x20-\x7e]*$/)
    expect(text).not.toContain('\\u')
  })
})

describe.each(schemas)('%s: the key of a storeroom item', (s) => {
  it('may start with a letter or a digit and keeps its other limits', async () => {
    const [row] = await storeroom(s, c)
    const set = (key: string) =>
      db.query(`update ${s}.item_definitions set basic_key = $2 where id = $1`, [row!.id, key])
    await db.exec('begin')
    await set(`9${'a'.repeat(79)}`)
    await set('0')
    await db.exec('rollback')
    for (const bad of ['', '-rope', '_rope', 'Rope', '1 rope', `9${'a'.repeat(80)}`])
      await expect(set(bad), bad).rejects.toThrow(/item_definitions_basic_key_check/)
  })
})

describe.each(schemas)('%s: a pack item whose reference starts with a digit', (s) => {
  it('is taken by a Player once per request, keeps one storeroom item and leaves the list', async () => {
    const offered = async () => {
      await asUser(player)
      const { items } = await scalar<{ items: { reference: string }[] }>(
        `select ${s}.list_takeable_pack_items($1, '', 60) result`,
        [c],
      )
      return items.map((i) => i.reference)
    }
    expect(await offered()).toEqual(expect.arrayContaining([digitKey, srdDigitKey]))
    const request = randomUUID()
    const first = await take(s, arin, digitPack, 'moon-blade', request)
    expect(first.created).toBe(true)
    expect(await take(s, arin, digitPack, 'moon-blade', request)).toEqual(first)
    expect(await take(s, arin, digitPack, 'moon-blade')).toMatchObject({
      created: false,
      definition_id: first.definition_id,
    })
    expect((await take(s, arin, srd, srdDigitKey)).created).toBe(true)
    const left = await offered()
    expect(left).not.toContain(digitKey)
    expect(left).not.toContain(srdDigitKey)
    const kept = await storeroom(s, c)
    expect(kept.filter((d) => d.basic_key === digitKey).map((d) => d.id)).toEqual([
      first.definition_id,
    ])
    expect(
      await scalar(
        `select sum(quantity)::int result from ${s}.inventory_items where definition_id = $1`,
        [first.definition_id],
      ),
    ).toBe(2)
  })

  it('comes in from the storeroom pack list, with the key the app computes, and takes updates', async () => {
    await asUser(dm)
    const { client, catalogue } = await packList(s)
    const zeta = catalogue.items.find((i) => i.key === `${refOf(digitPack)}--zeta`)!
    expect(client.choiceRows(catalogue, []).map((row) => row.key)).toContain(zeta.key)
    const sent = client.toImportItem(zeta, 'es', catalogue.descriptions)
    expect(await importItems(s, [sent])).toMatchObject({ created_count: 1 })
    expect(await importItems(s, [sent])).toMatchObject({ created_count: 0, skipped_count: 1 })
    expect(await importItems(s, [{ ...sent, name: 'Zeta II' }], true)).toMatchObject({
      updated_count: 1,
    })
    expect((await storeroom(s, c)).find((d) => d.basic_key === zeta.key)!.name).toBe('Zeta II')
    await asUser(dm)
    for (const key of ['-zeta', '_zeta', 'Zeta', ''])
      await expect(importItems(s, [{ ...sent, key }]), key).rejects.toThrow(/Invalid item 1/)
  })

  it('enters with the basic set at creation, as counted and as the app lists it, and its undo takes it out', async () => {
    await asUser(dm)
    const { client, catalogue } = await packList(s)
    const preset = client.presetRows(client.choiceRows(catalogue, []), 'basic').map((r) => r.key)
    expect(preset).toEqual(expect.arrayContaining([digitKey, letterKey, srdDigitKey, 'rope']))
    expect(await countBasic(s)).toBe(6)
    const fresh = await createCampaign(s, 'Fresh', true)
    const brought = await storeroom(s, fresh)
    expect(brought.map((d) => d.basic_key).sort()).toEqual([...preset].sort())
    await asUser(player)
    await refused(`select ${s}.undo_starter_items($1, $2)`, [fresh, randomUUID()], /Forbidden/)
    await asUser(dm)
    await db.query(`select ${s}.undo_starter_items($1, $2)`, [fresh, randomUUID()])
    expect((await storeroom(s, fresh)).every((d) => d.archived)).toBe(true)
    await asUser(dm)
    await db.query(`select ${s}.set_items_archived($1, $2, false, $3)`, [
      fresh,
      brought.map((d) => d.id),
      randomUUID(),
    ])
    expect((await storeroom(s, fresh)).some((d) => d.archived)).toBe(false)
  })

  it('counts as ready for a starting kit', async () => {
    await asSystem()
    expect(
      await scalar(`select ${priv(s)}.starting_kit_ready($1, $2) result`, [
        c,
        [srdDigitKey, 'rope', '-rope', 'missing'],
      ]),
    ).toEqual([srdDigitKey, 'rope'])
  })

  it('is refused to anon, outsiders, Players who import and the DM of another campaign', async () => {
    const key = `${refOf(digitPack)}--ember`
    const ember = { key, name: 'Ember', category: 'gear', weight_lb: 2, value_gp: 1 }
    const importSql = `select ${s}.import_basic_items($1, $2, $3)`
    const takeSql = `select ${s}.take_pack_item($1, $2, $3, 'ember', 1, $4)`
    const importArgs = [c, JSON.stringify([ember]), randomUUID()]
    const takeArgs = [c, arin, digitPack, randomUUID()]
    await asAnon()
    await refused(importSql, importArgs, /permission denied/)
    await refused(takeSql, takeArgs, /permission denied/)
    await refused(`select ${s}.count_basic_items('[]')`, [], /permission denied/)
    for (const who of [outsider, otherDm]) {
      await asUser(who)
      await refused(importSql, importArgs, /Forbidden/)
      await refused(takeSql, takeArgs, /Forbidden/)
    }
    await asUser(player)
    await refused(importSql, importArgs, /Forbidden/)
    await refused(`select ${priv(s)}.bring_basic_set($1, 'es')`, [c], /permission denied/)
    await refused(`select ${priv(s)}.starting_kit_ready($1, '{}')`, [c], /permission denied/)
    // A campaign of one's own gives no way to a character of another.
    await asUser(otherDm)
    await refused(takeSql, [elsewhere, arin, digitPack, randomUUID()], /Forbidden|unavailable/)
    expect((await storeroom(s, c)).map((d) => d.basic_key)).not.toContain(key)
    expect(await storeroom(s, elsewhere)).toEqual([])
  })
})

// The shapes the web read these answers with before this change, frozen here: today's clients.
const publishedInvitation = z.object({
  id: z.uuid(),
  campaign_id: z.uuid(),
  campaign_name: z.string(),
  character_id: z.uuid().nullable(),
  character_name: z.string().nullable(),
  email: z.email(),
  expires_at: z.iso.datetime({ offset: true }),
})
const publishedRequest = z.object({
  id: z.uuid(),
  campaign_id: z.uuid(),
  campaign_name: z.string(),
  status: z.enum(['pending', 'accepted', 'refused', 'withdrawn', 'lapsed']),
  created_at: z.iso.datetime({ offset: true }),
  expires_at: z.iso.datetime({ offset: true }),
})
const currentSchemas = async () =>
  Object.assign(
    {},
    await load('campaigns/domain/campaign'),
    await load('campaigns/domain/join-status'),
  ) as Record<'invitationSchema' | 'myJoinRequestSchema', { parse: (value: unknown) => Json }>
const without = (row: Json, key: string) =>
  Object.fromEntries(Object.entries(row).filter(([name]) => name !== key))
/** Rows as the API sends them (JSON), so dates are text. */
const answers = (s: Schema, fn: 'list_my_invitations' | 'my_join_requests') =>
  scalar<Json[]>(`select coalesce(jsonb_agg(to_jsonb(x)), '[]') result from ${s}.${fn}() x`)

describe.each(schemas)('%s: who invites', (s) => {
  const inviter = async (who: string) => {
    await asUser(who)
    return (await answers(s, 'list_my_invitations')).map((i) => i.inviter_username)
  }

  it('names the DM by their Rytta username, and today clients still read the answer', async () => {
    await asUser(invited)
    const list = await answers(s, 'list_my_invitations')
    expect(list).toHaveLength(1)
    expect(Object.keys(list[0]!).sort()).toEqual(
      [...Object.keys(publishedInvitation.shape), 'inviter_username'].sort(),
    )
    expect(list[0]).toMatchObject({ campaign_name: 'Eryndor', inviter_username: 'Olga' })
    const published = without(list[0]!, 'inviter_username')
    expect(publishedInvitation.parse(list[0])).toEqual(published)
    expect((await currentSchemas()).invitationSchema.parse(list[0])).toMatchObject(published)
  })

  it('names nobody when the sender has no username, stops being a DM or leaves', async () => {
    const guest = await user('guest')
    const second = await user('second', `Second_${s}`)
    await join(s, c, dm, second, 'dm')
    await asUser(coDm)
    const fromCoDm = await invite(s, c, guest)
    expect(await inviter(guest)).toEqual([null])
    await asUser(dm)
    await db.query(`select ${s}.revoke_campaign_invitation($1)`, [fromCoDm])
    await asUser(second)
    await invite(s, c, guest)
    expect(await inviter(guest)).toEqual([`Second_${s}`])
    for (const role of ['player', 'dm', null] as const) {
      await asUser(dm)
      await db.query(`select ${s}.change_campaign_member($1, $2, $3)`, [c, second, role])
      expect(await inviter(guest)).toEqual([role === 'dm' ? `Second_${s}` : null])
    }
  })

  it('never names a super admin with admin access, who cannot invite either', async () => {
    const guest = await user('guest')
    await asUser(admin)
    await db.query(`select ${s}.admin_enter_campaign($1)`, [c])
    await refused(`select ${s}.invite_campaign_member($1, $2)`, [c, emails.get(guest)], /Forbidden/)
    // Even with a row of theirs, their open access is not a seat of DM.
    await asSystem()
    await db.query(
      `insert into ${s}.campaign_invitations(campaign_id, email, created_by) values ($1, $2, $3)`,
      [c, emails.get(guest), admin],
    )
    expect(await inviter(guest)).toEqual([null])
    await asUser(admin)
    await db.query(`select ${s}.admin_exit_campaign($1)`, [c])
    expect(await inviter(guest)).toEqual([null])
  })

  it('answers the invited account only', async () => {
    await asAnon()
    await refused(`select * from ${s}.list_my_invitations()`, [], /permission denied/)
    for (const who of [outsider, player, dm, otherDm]) {
      await asUser(who)
      expect(await answers(s, 'list_my_invitations')).toEqual([])
    }
    await refused(`select ${priv(s)}.join_public_name($1)`, [dm], /permission denied/)
  })
})

describe.each(schemas)('%s: the DM of a table one waits for', (s) => {
  /** A table of its own, so its DMs change without touching the other tests. */
  const table = async (owner: string) => {
    await asUser(owner)
    const id = await scalar<string>(`select ${s}.create_campaign('Table') result`)
    const code = await scalar<string>(
      `select code result from ${s}.ensure_campaign_join_code($1)`,
      [id],
    )
    return { id, code }
  }
  const ask = async (who: string, code: string) => {
    await asUser(who)
    await db.query(`select ${s}.request_campaign_join($1)`, [code])
  }
  const named = async () => (await answers(s, 'my_join_requests')).map((r) => r.dm_name)
  const previewNames = async (code: string) =>
    (await scalar<{ dm_names: string[] }>(`select ${s}.preview_campaign_join($1) result`, [code]))
      .dm_names

  it('is the first name of the join preview, and today clients still read the answer', async () => {
    const t = await table(dm)
    const second = await user('second', `Bram_${s}`)
    await join(s, t.id, dm, second, 'dm')
    const guest = await user('guest')
    await ask(guest, t.code)
    const list = await answers(s, 'my_join_requests')
    expect(list).toHaveLength(1)
    expect(Object.keys(list[0]!).sort()).toEqual(
      [...Object.keys(publishedRequest.shape), 'dm_name'].sort(),
    )
    expect(await previewNames(t.code)).toEqual(['Olga', `Bram_${s}`])
    expect(list[0]).toMatchObject({ status: 'pending', campaign_name: 'Table', dm_name: 'Olga' })
    const published = without(list[0]!, 'dm_name')
    expect(publishedRequest.parse(list[0])).toEqual(published)
    expect((await currentSchemas()).myJoinRequestSchema.parse(list[0])).toMatchObject(published)
    // The first DM leaves the role: the request names the one who holds it.
    await asUser(second)
    await db.query(`select ${s}.change_campaign_member($1, $2, 'player')`, [t.id, dm])
    await asUser(guest)
    expect(await named()).toEqual([`Bram_${s}`])
  })

  it('is null without a username, never the sign-in name or a super admin with admin access', async () => {
    const plain = await user('plain')
    const t = await table(plain)
    const guest = await user('guest')
    await ask(guest, t.code)
    expect(await named()).toEqual([null])
    await asUser(admin)
    await db.query(`select ${s}.admin_enter_campaign($1)`, [t.id])
    await asUser(guest)
    expect(await named()).toEqual([null])
    expect(await previewNames(t.code)).toEqual([])
  })

  it.each(['pending', 'past its time', 'lapsed', 'refused', 'accepted', 'removed'])(
    'names the DM only while the request waits: %s',
    async (state) => {
      const t = await table(dm)
      const guest = await user('guest')
      await ask(guest, t.code)
      const [request] = await answers(s, 'my_join_requests')
      expect(request!.dm_name).toBe('Olga')
      if (state === 'past its time' || state === 'lapsed') {
        await asSystem()
        await db.query(
          `update ${priv(s)}.campaign_join_requests set created_at = now() - interval '49 hours',
             expires_at = now() - interval '1 hour', status = $2 where id = $1`,
          [request!.id, state === 'lapsed' ? 'lapsed' : 'pending'],
        )
      } else if (state !== 'pending') {
        await asUser(dm)
        await db.query(`select ${s}.decide_campaign_join($1, $2)`, [
          request!.id,
          state !== 'refused',
        ])
        if (state === 'removed')
          await db.query(`select ${s}.change_campaign_member($1, $2, null)`, [t.id, guest])
      }
      await asUser(guest)
      const status = { 'past its time': 'lapsed', removed: 'accepted' }[state] ?? state
      expect(await answers(s, 'my_join_requests')).toEqual([
        expect.objectContaining({ status, dm_name: state === 'pending' ? 'Olga' : null }),
      ])
    },
  )

  it('answers the requester only', async () => {
    const t = await table(dm)
    await ask(await user('guest'), t.code)
    await asAnon()
    await refused(`select * from ${s}.my_join_requests()`, [], /permission denied/)
    for (const who of [outsider, player, dm, otherDm]) {
      await asUser(who)
      expect(await answers(s, 'my_join_requests')).toEqual([])
    }
  })
})
