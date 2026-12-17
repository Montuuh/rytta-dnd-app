import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-225: the party sheets the Oracle reads, without the private parts of a build; since
// 20270126120000 every stack also says what the item is (equipment and tools); since
// 20270206120000 a Player reads only the basics of a teammate's sheet (owner, 17 December 2026).
const migration = '20270112130000_oracle_party_sheets.sql'
const db = new PGlite()
type Json = Record<string, unknown>
type Sheet = {
  id: string
  name: string
  level: number
  basic?: boolean
  build: Json & { spells: Json[] }
  vitals: Json | null
  inventory: (Json & { item: string; quantity: number; equipped: string | null })[]
}
const schemas = ['public', 'pre'] as const
type Schema = (typeof schemas)[number]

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
const scalar = async <T = string>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result

const emails = new Map<string, string>()
async function user(label: string) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await asSystem()
  await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())', [
    id,
    emails.get(id),
  ])
  return id
}
const build = {
  classKey: 'wizard',
  classLabel: 'Wizard',
  casterKind: 'full',
  appearance: 'Tall, grey cloak',
  notes: 'Secretly the heir of the duke',
  removed: ['tracker:x'],
  layout: { hidden: ['notes'] },
  origin: 'full',
  subclass: 'Abjurer',
  speciesKey: 'elf',
  speciesLabel: 'Elf',
  baseAbilities: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 10 },
  bonuses: { int: 2 },
  saves: { int: true },
  features: [{ name: 'Arcane Ward', description: 'A ward of magic.' }],
  spells: [
    {
      id: 's1',
      name: 'Shield',
      level: 1,
      concentration: false,
      ritual: false,
      prepared: true,
      notes: 'Owes the coven a favour',
    },
  ],
}

async function table(schema: Schema) {
  const dm = await user('dm'),
    player = await user('player'),
    peer = await user('peer'),
    outsider = await user('outsider'),
    otherDm = await user('otherdm')
  const join = async (c: string, who: string) => {
    await asUser(dm)
    const invitation = await scalar(`select ${schema}.invite_campaign_member($1,$2) result`, [
      c,
      emails.get(who),
    ])
    await asUser(who)
    await db.query(`select ${schema}.respond_campaign_invitation($1,true)`, [invitation])
  }
  const own = async (c: string, who: string, name: string) => {
    await asUser(who)
    const id = await scalar(`select ${schema}.create_own_character($1,$2,$3) result`, [
      c,
      name,
      randomUUID(),
    ])
    await db.query(`select ${schema}.save_character_sheet($1,$2,0,3,20,14,$3,true,$4)`, [
      c,
      id,
      JSON.stringify(build),
      randomUUID(),
    ])
    return id
  }
  await asUser(dm)
  const c = await scalar(`select ${schema}.create_campaign('Party sheets') result`)
  const free = await scalar(`select ${schema}.create_character($1,'Free NPC') result`, [c])
  await asUser(otherDm)
  const other = await scalar(`select ${schema}.create_campaign('Elsewhere') result`)
  await join(c, player)
  await join(c, peer)
  const arin = await own(c, player, 'Arin')
  const bea = await own(c, peer, 'Bea')
  // A rope and thieves' tools for Bea, and a magic dagger in her hand, given by the DM.
  await asSystem()
  const rope = randomUUID(),
    tools = randomUUID(),
    dagger = randomUUID()
  await db.query(
    `insert into ${schema}.item_definitions(id,campaign_id,name,category,origin,created_by) values ($1,$2,'Rope','gear','dm',$3)`,
    [rope, c, dm],
  )
  await db.query(
    `insert into ${schema}.item_definitions(id,campaign_id,name,category,origin,created_by,weight_lb,description) values ($1,$2,'Thieves'' Tools','tool','dm',$3,1,'Picks and a small mirror.')`,
    [tools, c, dm],
  )
  await db.query(
    `insert into ${schema}.item_definitions(id,campaign_id,name,category,rarity,origin,created_by,slot_kind,properties,description,translations,value_gp)
     values ($1,$2,'Frost Dagger','weapon','rare','dm',$3,'one_hand',$4,$5,$6,500)`,
    [
      dagger,
      c,
      dm,
      JSON.stringify({ dice: '1d4', damageType: 'piercing', finesse: true, attackBonus: 1 }),
      'Cold to the touch. ' + 'x'.repeat(2500),
      JSON.stringify({ es: { name: 'Daga de escarcha', description: 'Fría al tacto.' } }),
    ],
  )
  for (const [definition, quantity, slot] of [
    [rope, 2, null],
    [tools, 1, null],
    [dagger, 1, 'main_hand'],
  ] as const)
    await db.query(
      `insert into ${schema}.inventory_items(campaign_id,character_id,definition_id,quantity,source,notes,equipped_slot) values ($1,$2,$3,$4,'dm','Stolen from the guard',$5)`,
      [c, bea, definition, quantity, slot],
    )
  const sheets = async (campaign = c) =>
    scalar<Sheet[]>(`select ${schema}.get_party_sheets($1) result`, [campaign])
  return { c, other, dm, player, peer, outsider, otherDm, arin, bea, free, sheets }
}

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}');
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
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of files.filter((f) => f >= migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
}, 120000)
afterAll(() => db.close())

describe('get_party_sheets', () => {
  it.each(schemas)(
    '%s: a Player reads their own sheet in full, without the private fields',
    async (schema) => {
      const t = await table(schema)
      await asUser(t.peer)
      const sheets = await t.sheets()
      expect(sheets.map((s) => s.name)).toEqual(['Arin', 'Bea'])
      const bea = sheets.find((s) => s.name === 'Bea')!
      expect(bea).not.toHaveProperty('basic')
      expect(bea.level).toBe(3)
      expect(bea.build).toMatchObject({ classKey: 'wizard', appearance: 'Tall, grey cloak' })
      for (const key of ['notes', 'removed', 'layout', 'origin'])
        expect(bea.build).not.toHaveProperty(key)
      expect(bea.build.spells).toEqual([expect.objectContaining({ name: 'Shield' })])
      expect(bea.build.spells[0]).not.toHaveProperty('notes')
      expect(JSON.stringify(sheets)).not.toContain('Secretly')
      expect(JSON.stringify(sheets)).not.toContain('coven')
      expect(JSON.stringify(sheets)).not.toContain('Stolen')
      expect(bea.vitals).toMatchObject({ current_hp: expect.any(Number), conditions: [] })
      expect(bea.inventory.map((s) => s.item)).toEqual(['Frost Dagger', 'Rope', "Thieves' Tools"])
      const [dagger, rope, tools] = bea.inventory
      expect(dagger).toMatchObject({
        quantity: 1,
        equipped: 'main_hand',
        category: 'weapon',
        rarity: 'rare',
        properties: { dice: '1d4', damageType: 'piercing', finesse: true, attackBonus: 1 },
        translations: { es: { name: 'Daga de escarcha', description: 'Fría al tacto.' } },
      })
      expect(dagger!.description).toHaveLength(2000)
      expect(rope).toMatchObject({ quantity: 2, equipped: null, category: 'gear' })
      expect(tools).toMatchObject({
        category: 'tool',
        weight_lb: 1,
        description: 'Picks and a small mirror.',
      })
      // The price stays with the DM and the stack's own notes with its owner.
      for (const stack of bea.inventory) {
        expect(stack).not.toHaveProperty('value_gp')
        expect(stack).not.toHaveProperty('notes')
      }
    },
  )

  it.each(schemas)(
    "%s: a Player reads only the basics of a teammate's sheet, and live health if shared",
    async (schema) => {
      const t = await table(schema)
      // Her player stops sharing live health (characters share it by default).
      await asSystem()
      await db.query(`update ${schema}.characters set shares_live = false where id = $1`, [t.bea])
      await asUser(t.player)
      const sheets = await t.sheets()
      expect(sheets.map((s) => s.name)).toEqual(['Arin', 'Bea'])
      expect(sheets.find((s) => s.name === 'Arin')).not.toHaveProperty('basic')
      const bea = sheets.find((s) => s.name === 'Bea')!
      expect(Object.keys(bea).sort()).toEqual(
        [
          'armor_class',
          'basic',
          'build',
          'id',
          'level',
          'max_hp',
          'name',
          'status',
          'vitals',
        ].sort(),
      )
      expect(bea).toMatchObject({
        basic: true,
        level: 3,
        max_hp: 20,
        armor_class: expect.any(Number),
      })
      expect(bea.build).toEqual({
        classKey: 'wizard',
        classLabel: 'Wizard',
        subclass: 'Abjurer',
        speciesKey: 'elf',
        speciesLabel: 'Elf',
        baseAbilities: build.baseAbilities,
        bonuses: build.bonuses,
      })
      // Not shared: none of her live health reaches a teammate.
      expect(bea.vitals).toBeNull()
      for (const word of [
        'Frost',
        'Rope',
        'Shield',
        'Arcane',
        'Tall',
        'Secretly',
        'coven',
        'Stolen',
      ])
        expect(JSON.stringify(bea)).not.toContain(word)
      // Once she shares it, a teammate reads her hit points and conditions, as in the app.
      await asSystem()
      await db.query(`update ${schema}.characters set shares_live = true where id = $1`, [t.bea])
      await asUser(t.player)
      const shared = (await t.sheets()).find((s) => s.name === 'Bea')!
      expect(shared.basic).toBe(true)
      expect(shared.vitals).toEqual({
        current_hp: expect.any(Number),
        temp_hp: expect.any(Number),
        conditions: [],
        concentration: null,
      })
      expect(shared).not.toHaveProperty('inventory')
    },
  )

  it.each(schemas)(
    '%s: the DM reads the same party in full, never the free characters',
    async (schema) => {
      const t = await table(schema)
      await asUser(t.dm)
      const sheets = await t.sheets()
      expect(sheets.map((s) => s.id).sort()).toEqual([t.arin, t.bea].sort())
      for (const sheet of sheets) expect(sheet).not.toHaveProperty('basic')
      expect(sheets.find((s) => s.name === 'Bea')!.inventory.map((s) => s.item)).toEqual([
        'Frost Dagger',
        'Rope',
        "Thieves' Tools",
      ])
    },
  )

  it.each(schemas)(
    '%s: admin access reads in full while open; a malformed build reaches no teammate',
    async (schema) => {
      const t = await table(schema)
      const admin = await user('admin')
      await asSystem()
      await db.query(
        `insert into ${schema === 'pre' ? 'pre_private' : 'private'}.super_admins(user_id) values ($1)`,
        [admin],
      )
      await asUser(admin)
      await expect(t.sheets()).rejects.toThrow('Forbidden')
      await db.query(`select ${schema}.admin_enter_campaign($1)`, [t.c])
      const sheets = await t.sheets()
      for (const sheet of sheets) expect(sheet).not.toHaveProperty('basic')
      expect(sheets.find((s) => s.name === 'Bea')!.inventory).toHaveLength(3)
      await db.query(`select ${schema}.admin_exit_campaign($1)`, [t.c])
      await expect(t.sheets()).rejects.toThrow('Forbidden')
      // Odd values in a build (objects or lists for text, extra keys, text for bonuses) stay out.
      await asSystem()
      await db.query(
        `update ${schema}.character_sheets set build = build || $2::jsonb where character_id = $1`,
        [
          t.bea,
          JSON.stringify({
            subclass: { secret: 'Hidden plan' },
            classLabel: ['Wizard', 'Hidden plan'],
            baseAbilities: { str: 8, luck: 18 },
            bonuses: 'Hidden plan',
          }),
        ],
      )
      await asUser(t.player)
      const bea = (await t.sheets()).find((s) => s.name === 'Bea')!
      expect(bea.build).toEqual({
        classKey: 'wizard',
        speciesKey: 'elf',
        speciesLabel: 'Elf',
        baseAbilities: { str: 8 },
      })
    },
  )

  it.each(schemas)(
    '%s: anon, outsiders, other DMs and former members are refused',
    async (schema) => {
      const t = await table(schema)
      await asAnon()
      await expect(t.sheets()).rejects.toThrow(/permission denied|Forbidden/)
      for (const who of [t.outsider, t.otherDm]) {
        await asUser(who)
        await expect(t.sheets()).rejects.toThrow('Forbidden')
      }
      // A DM of another campaign asking for it through their own campaign id reads only theirs.
      await asUser(t.otherDm)
      expect(await t.sheets(t.other)).toEqual([])
      await asUser(t.dm)
      await db.query(`select ${schema}.change_campaign_member($1,$2,null)`, [t.c, t.peer])
      await asUser(t.peer)
      await expect(t.sheets()).rejects.toThrow('Forbidden')
    },
  )
})
