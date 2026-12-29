import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-280, RYT-281: a creature under the fog never leaves the server, one hidden state for the map and
// the fight, the fog put back as it was, and which tokens stand on the table as miniatures.
const migration = '20270309120000_map_and_fight_together.sql'
const db = new PGlite()
const dm = randomUUID(),
  player = randomUUID(),
  outsider = randomUUID(),
  otherDm = randomUUID()
const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}
const asSystem = async () => {
  await db.exec('reset role')
}
const asAnon = async () => {
  await db.exec('reset role; set role anon')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
type Json = Record<string, unknown>
type Item = Json & { id: string; kind: string; label: string | null; data: Json }
type View = {
  role: string
  live: Json & { scene_id: string | null; revision: number }
  scene: (Json & { id: string; fog: { base: string; ops: Json[] }; rooms?: unknown }) | null
  items: Item[]
  card: Json | null
  track: Json | null
}
const one = async <T = Json>(sql: string, args: unknown[] = []) =>
  (await db.query<T>(sql, args)).rows[0]!
const res = async <T = Json>(sql: string, args: unknown[] = []) =>
  (await one<{ result: T }>(sql, args)).result

function api(schema = 'public') {
  const call = <T = Json>(fn: string, args: unknown[]) =>
    res<T>(`select ${schema}.${fn}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`, args)
  return {
    view: (c: string, scene: string | null, table = false) =>
      call<View>('get_tabletop', [c, scene, table]),
    scenes: (c: string) => call<{ scenes: Json[]; live: Json }>('list_tabletop_scenes', [c]),
    library: (c: string) => call<{ cards: Json[]; tracks: Json[] }>('get_tabletop_library', [c]),
    save: (c: string, scene: string | null, fields: Json, rev: number | null, key = randomUUID()) =>
      call<Json & { id: string; revision: number }>('save_tabletop_scene', [
        c,
        scene,
        JSON.stringify(fields),
        rev,
        key,
      ]),
    remove: (c: string, scene: string) => call('delete_tabletop_scene', [c, scene, randomUUID()]),
    put: (c: string, scene: string, items: Json[], key = randomUUID()) =>
      call<Item[]>('put_tabletop_items', [c, scene, JSON.stringify(items), key]),
    drop: (c: string, scene: string, ids: string[]) =>
      call('delete_tabletop_items', [c, scene, ids, randomUUID()]),
    fog: (c: string, scene: string, op: Json) =>
      call<{ fog: { base: string; ops: Json[] } }>('change_tabletop_fog', [
        c,
        scene,
        JSON.stringify(op),
        randomUUID(),
      ]),
    live: (c: string, patch: Json, key = randomUUID()) =>
      call<Json & { revision: number }>('set_tabletop_live', [c, JSON.stringify(patch), key]),
    card: (c: string, id: string | null, fields: Json) =>
      call<Json & { id: string }>('save_tabletop_card', [
        c,
        id,
        JSON.stringify(fields),
        randomUUID(),
      ]),
    dropCard: (c: string, id: string) => call('delete_tabletop_card', [c, id, randomUUID()]),
    track: (c: string, title: string, path: string) =>
      call<Json & { id: string }>('add_tabletop_track', [
        c,
        title,
        path,
        'audio/mpeg',
        1024,
        randomUUID(),
      ]),
    dropTrack: (c: string, id: string) => call('delete_tabletop_track', [c, id, randomUUID()]),
    fire: (c: string, id: string, reset = false) =>
      call<Json>('fire_tabletop_event', [c, id, reset, randomUUID()]),
    encounter: async (c: string, name: string) =>
      (
        (await call('create_encounter', [c, name, randomUUID()])) as unknown as {
          encounter_id: string
        }
      ).encounter_id,
    add: (c: string, e: string, entries: Json[]) =>
      call('add_combatants', [c, e, JSON.stringify(entries), randomUUID()]),
    status: (c: string, e: string, s: string) =>
      call('set_encounter_status', [c, e, s, randomUUID()]),
    update: (c: string, id: string, patch: Json) =>
      call('update_combatant', [c, id, JSON.stringify(patch), randomUUID()]),
  }
}
const pub = api()

async function setup(schema = 'public') {
  await asUser(dm)
  const c = (await one<{ id: string }>(`select ${schema}.create_campaign('Map table') id`)).id
  const arin = (await one<{ id: string }>(`select ${schema}.create_character($1,'Arin') id`, [c]))
    .id
  const invite = (
    await one<{ id: string }>(`select ${schema}.invite_character_player($1,$2,$3) id`, [
      c,
      arin,
      'player@example.com',
    ])
  ).id
  await asUser(player)
  await db.query(`select ${schema}.respond_campaign_invitation($1,true)`, [invite])
  await asUser(dm)
  return { c, arin }
}
const modules = (c: string, list: string[], schema = 'public') =>
  db.query(`select ${schema}.set_campaign_modules($1, $2::text[])`, [c, list])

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
    create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated, anon;
    grant select, insert, delete on storage.objects to authenticated;`)
  const files = readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()
  for (const file of files.filter((f) => f < migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  // A PRE copied (ETL) before this migration exercises its guarded PRE mirror.
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of files.filter((f) => f >= migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
}, 90000)
afterAll(() => db.close())

const token = (view: View, label: string) => view.items.find((i) => i.label === label)
const combatants = async (e: string, schema = 'public') =>
  new Map(
    (
      await db.query<{ id: string; name: string; hidden: boolean }>(
        `select id, name, hidden from ${schema}.encounter_combatants where encounter_id = $1`,
        [e],
      )
    ).rows.map((r) => [r.name, r]),
  )

/** A scene on the table with two rooms under the DM's fog and a live fight. */
async function fight(schema = 'public') {
  const on = api(schema)
  const { c, arin } = await setup(schema)
  await modules(c, ['party', 'combat', 'tabletop'], schema)
  const scene = await on.save(
    c,
    null,
    {
      name: 'Crypt',
      cols: 30,
      rows: 20,
      fog_enabled: true,
      rooms: [
        { id: 'r1', rects: [[2, 2, 6, 4]] },
        { id: 'r2', rects: [[12, 2, 6, 6]] },
      ],
    },
    null,
  )
  const e = await on.encounter(c, 'Ambush')
  await on.add(c, e, [
    { kind: 'npc', name: 'Ghoul', max_hp: 22, armor_class: 12 },
    { kind: 'npc', name: 'Wight', max_hp: 45, armor_class: 14, hidden: true },
    { kind: 'character', character_id: arin },
  ])
  const who = await combatants(e, schema)
  await on.put(c, scene.id, [
    { kind: 'token', x: 13, y: 3, label: 'Ghoul', combatant_id: who.get('Ghoul')!.id },
    { kind: 'token', x: 14, y: 5, label: 'Wight', combatant_id: who.get('Wight')!.id },
    { kind: 'token', x: 3, y: 3, label: 'Arin', character_id: arin },
    { kind: 'token', x: 20, y: 15, w: 2, h: 2, label: 'Ogre', data: { size: 'large' } },
  ])
  await on.status(c, e, 'active')
  await on.live(c, { scene_id: scene.id })
  return { on, c, arin, scene, e, who }
}
const seen = (view: View) => view.items.map((i) => i.label).sort()

for (const schema of ['public', 'pre'])
  describe(`RYT-280 what the fog covers (${schema})`, () => {
    it('sends a creature only once the middle of one of its squares is uncovered', async () => {
      const { on, c, scene } = await fight(schema)
      // The table screen, also from the DM's account: nobody, nothing is revealed yet.
      expect(seen(await on.view(c, null, true))).toEqual([])
      await asUser(player)
      // A Player always gets their own character.
      expect(seen(await on.view(c, null))).toEqual(['Arin'])
      await asUser(dm)
      expect(seen(await on.view(c, scene.id))).toEqual(['Arin', 'Ghoul', 'Ogre', 'Wight'])
      const table = async (op: Json) => {
        await on.fog(c, scene.id, op)
        return seen(await on.view(c, null, true))
      }
      expect(await table({ mode: 'reveal', shape: 'room', room: 'r1' })).toEqual(['Arin'])
      // The Wight is hidden in the fight: its room does not show it.
      expect(await table({ mode: 'reveal', shape: 'room', room: 'r2' })).toEqual(['Arin', 'Ghoul'])
      expect(await table({ mode: 'hide', shape: 'room', room: 'r2' })).toEqual(['Arin'])
      // One square of the ogre's four is enough; a corner of a square is not.
      expect(await table({ mode: 'reveal', shape: 'rect', x: 19, y: 14, w: 1.4, h: 1.4 })).toEqual([
        'Arin',
      ])
      expect(await table({ mode: 'reveal', shape: 'circle', x: 21.5, y: 16.5, r: 0.25 })).toEqual([
        'Arin',
        'Ogre',
      ])
      // A stroke uncovers what it passes over between two of its points, as wide as the brush.
      expect(
        await table({
          mode: 'reveal',
          shape: 'brush',
          r: 1,
          points: [
            [10, 4],
            [17, 4],
          ],
        }),
      ).toEqual(['Arin', 'Ghoul', 'Ogre'])
      expect(await table({ mode: 'hide', shape: 'brush', r: 1, points: [[13.5, 3.5]] })).toEqual([
        'Arin',
        'Ogre',
      ])
      expect(await table({ reset: 'revealed' })).toEqual(['Arin', 'Ghoul', 'Ogre'])
      expect(await table({ mode: 'hide', shape: 'rect', x: 12, y: 2, w: 6, h: 6 })).toEqual([
        'Arin',
        'Ogre',
      ])
    })

    it('keeps the name of a creature under the fog out of the whole answer', async () => {
      const { on, c } = await fight(schema)
      await asUser(player)
      const text = JSON.stringify(await on.view(c, null))
      expect(text).not.toMatch(/Ghoul|Wight|Ogre/)
    })

    it('sends every creature when the scene has no fog', async () => {
      const { on, c, scene } = await fight(schema)
      await on.save(c, scene.id, { fog_enabled: false }, scene.revision)
      expect(seen(await on.view(c, null, true))).toEqual(['Arin', 'Ghoul', 'Ogre'])
    })
  })

for (const schema of ['public', 'pre'])
  describe(`RYT-280 one hidden state (${schema})`, () => {
    const hidden = async (view: View, label: string) => token(view, label)?.hidden

    it('an ambush shows the creature on the map and in the fight', async () => {
      const { on, c, scene, e } = await fight(schema)
      expect(await hidden(await on.view(c, scene.id), 'Wight')).toBe(true)
      const [event] = await on.put(c, scene.id, [
        {
          kind: 'event',
          x: 13,
          y: 4,
          label: 'Ambush',
          secret: { actions: { reveal_room: 'r2', show_hidden: true } },
        },
      ])
      await on.fire(c, event!.id)
      expect((await combatants(e, schema)).get('Wight')!.hidden).toBe(false)
      expect(seen(await on.view(c, null, true))).toEqual(['Ghoul', 'Wight'])
      const log = await db.query<{ n: number }>(
        `select count(*)::int n from ${schema}.encounter_events where encounter_id = $1 and kind = 'reveal'`,
        [e],
      )
      expect(log.rows[0]!.n).toBe(1)
    })

    it('showing and hiding in the fight moves the token, in every scene, and tells the table once', async () => {
      const { on, c, scene, who } = await fight(schema)
      const other = await on.save(c, null, { name: 'Copy' }, null)
      const wight = who.get('Wight')!.id
      // Placed without saying so: the fight hides it, so it starts hidden.
      await on.put(c, other.id, [
        { kind: 'token', x: 1, y: 1, label: 'Wight', combatant_id: wight },
      ])
      expect(await hidden(await on.view(c, other.id), 'Wight')).toBe(true)
      const before = (await on.view(c, null, true)).live.revision
      await on.update(c, wight, { hidden: false })
      for (const id of [scene.id, other.id])
        expect(await hidden(await on.view(c, id), 'Wight')).toBe(false)
      expect((await on.view(c, null, true)).live.revision).toBe(before + 1)
      await on.update(c, wight, { hidden: true })
      for (const id of [scene.id, other.id])
        expect(await hidden(await on.view(c, id), 'Wight')).toBe(true)
    })

    it('hiding on the map hides in the fight, and a move changes neither', async () => {
      const { on, c, scene, e } = await fight(schema)
      const ghoul = token(await on.view(c, scene.id), 'Ghoul')!
      const revision = async () =>
        (await one<{ r: string }>(`select revision r from ${schema}.encounters where id = $1`, [e]))
          .r
      const still = await revision()
      await on.put(c, scene.id, [{ id: ghoul.id, x: 15, y: 3 }])
      expect(await revision()).toBe(still)
      await on.put(c, scene.id, [{ id: ghoul.id, hidden: true }])
      expect((await combatants(e, schema)).get('Ghoul')!.hidden).toBe(true)
      expect(await revision()).not.toBe(still)
    })

    it('a shown token that is given a hidden creature hides, and the creature stays hidden', async () => {
      const { on, c, scene, e, who } = await fight(schema)
      const [loose] = await on.put(c, scene.id, [{ kind: 'token', x: 2, y: 2, label: 'Statue' }])
      await on.put(c, scene.id, [{ id: loose!.id, combatant_id: who.get('Wight')!.id }])
      expect(await hidden(await on.view(c, scene.id), 'Statue')).toBe(true)
      expect((await combatants(e, schema)).get('Wight')!.hidden).toBe(true)
      expect(seen(await on.view(c, null, true))).not.toContain('Statue')
    })

    it('a move leaves alone two sides that did not agree from before', async () => {
      const { on, c, scene, e } = await fight(schema)
      const ghoul = token(await on.view(c, scene.id), 'Ghoul')!
      await asSystem()
      await db.exec(`alter table ${schema}.tabletop_items disable trigger hidden_to_fight`)
      await db.query(`update ${schema}.tabletop_items set hidden = true where id = $1`, [ghoul.id])
      await db.exec(`alter table ${schema}.tabletop_items enable trigger hidden_to_fight`)
      await asUser(dm)
      await on.put(c, scene.id, [{ id: ghoul.id, x: 15, y: 3 }])
      expect((await combatants(e, schema)).get('Ghoul')!.hidden).toBe(false)
    })

    it('tidying the map after the fight does not change its summary', async () => {
      const { on, c, scene, e } = await fight(schema)
      const ghoul = token(await on.view(c, scene.id), 'Ghoul')!
      await asSystem()
      await db.query(`update ${schema}.encounters set status = 'ended' where id = $1`, [e])
      await asUser(dm)
      await on.put(c, scene.id, [{ id: ghoul.id, hidden: true }])
      expect((await combatants(e, schema)).get('Ghoul')!.hidden).toBe(false)
    })
  })

describe('RYT-283 where a door stands', () => {
  it('goes into the wall between a room and its passage, or between two rooms of a building', async () => {
    const { on, c } = await fight()
    const door = (x: number, y: number, rotation: number) => ({
      kind: 'door',
      x,
      y,
      rotation,
      data: { state: 'closed', rooms: ['r1'] },
    })
    const upload = async (fields: Json, doors: Json[]) => {
      await asSystem()
      const path = `public/${c}/map/${randomUUID()}.webp`
      await db.query("insert into storage.objects(bucket_id, name) values ('tabletop-media', $1)", [
        path,
      ])
      await asUser(dm)
      const map = { map_path: path, map_width: 640, map_height: 640, cols: 20, rows: 20 }
      const scene = await on.save(
        c,
        null,
        { name: 'M', map_kind: 'generated', ...map, ...fields },
        null,
      )
      await on.put(c, scene.id, doors)
      await on.live(c, { scene_id: scene.id })
      return (await on.view(c, null, true)).items.map((i) => [i.data.sits, i.data.rooms])
    }
    expect(
      await upload(
        {
          rooms: [
            { id: 'r1', rects: [[2, 2, 4, 4]] },
            { id: 'pass-1', rects: [[6, 3, 5, 1]] },
          ],
        },
        [door(6, 3.5, 90)],
      ),
    ).toEqual([[0.17, undefined]])
    expect(
      await upload({ rooms: [{ id: 'kitchen', rects: [[4, 4, 4, 4]] }] }, [door(5.5, 4, 0)]),
    ).toEqual([[-0.5, undefined]])
    expect(await upload({ map_kind: 'upload' }, [door(5.5, 4, 0)])).toEqual([[0, undefined]])
  })
})

for (const schema of ['public', 'pre'])
  describe(`RYT-284 what the table knows of the place (${schema})`, () => {
    type Table = Awaited<ReturnType<typeof fight>>
    const seen = async ({ on, c }: Table, recipe: Json | null, map_kind = 'generated') => {
      await asSystem()
      const path = `${schema}/${c}/map/${randomUUID()}.webp`
      await db.query("insert into storage.objects(bucket_id, name) values ('tabletop-media', $1)", [
        path,
      ])
      await asUser(dm)
      const map = { map_path: path, map_width: 640, map_height: 640, cols: 20, rows: 20 }
      const scene = await on.save(c, null, { name: 'M', map_kind, ...map, recipe }, null)
      await on.live(c, { scene_id: scene.id })
      const full = (await on.view(c, scene.id)).scene!
      const table = (await on.view(c, null, true)).scene!
      await asUser(player)
      const own = (await on.view(c, null)).scene!
      expect(own.setting).toEqual(table.setting)
      expect(full.setting).toEqual(table.setting)
      for (const scene of [table, own]) {
        expect(scene).not.toHaveProperty('recipe')
        expect(JSON.stringify(scene)).not.toContain('"seed"')
      }
      return table.setting
    }
    const recipe = { kind: 'dungeon', seed: 4242, look: 'painted', theme: 'temple', version: 4 }

    it('sends the kind and theme of a generated map to everyone, and nothing else of its recipe', async () => {
      const on = await fight(schema)
      expect(await seen(on, { ...recipe, secret: true, note: 'behind the altar' })).toEqual({
        kind: 'dungeon',
        theme: 'temple',
      })
      expect(await seen(on, { kind: 'crypt', seed: 1, look: 'ink', version: 2 })).toEqual({
        kind: 'crypt',
        theme: null,
      })
    })

    it('sends nothing of other maps, nor text that is not a theme', async () => {
      const on = await fight(schema)
      expect(await seen(on, recipe, 'upload')).toBeNull()
      expect(await seen(on, null)).toBeNull()
      expect(await seen(on, { ...recipe, kind: 'The Lich Lair' })).toBeNull()
      for (const kind of ['constructor', 'behindthealtar', true, 7, ['dungeon']])
        expect(await seen(on, { ...recipe, kind })).toBeNull()
      for (const theme of ['the lich waits', 'gold', true, null])
        expect(await seen(on, { ...recipe, theme })).toEqual({ kind: 'dungeon', theme: null })
    })
  })

describe('RYT-284 the migration', () => {
  it('changes nothing the second time', async () => {
    await asSystem()
    const read = () =>
      one<{ def: string }>(
        "select pg_get_functiondef('private.tabletop_scene_json(public.tabletop_scenes,boolean)'::regprocedure) def",
      )
    const before = await read()
    await db.exec(readFileSync('supabase/migrations/20270310120000_map_setting.sql', 'utf8'))
    expect(await read()).toEqual(before)
  })
})

describe('RYT-281 the fog as it was', () => {
  it('puts back every kind of change, also after hiding it all', async () => {
    const { on, c, scene } = await fight()
    await on.fog(c, scene.id, { mode: 'reveal', shape: 'room', room: 'r1' })
    await on.fog(c, scene.id, { mode: 'reveal', shape: 'circle', x: 5, y: 5, r: 2 })
    const { fog } = await on.fog(c, scene.id, {
      mode: 'hide',
      shape: 'brush',
      r: 1,
      points: [[1, 1]],
    })
    await on.fog(c, scene.id, { reset: 'revealed' })
    expect((await on.fog(c, scene.id, { restore: fog })).fog).toEqual(fog)
    expect((await on.view(c, scene.id)).scene!.fog).toEqual(fog)
    // An empty one stays an empty list.
    const empty = { base: 'hidden', ops: [] }
    expect((await on.fog(c, scene.id, { restore: empty })).fog).toEqual(empty)
  })

  it('refuses a fog that is not one, and everyone but the DM', async () => {
    const { on, c, scene } = await fight()
    const good = { mode: 'reveal', shape: 'rects', rects: [[1, 1, 2, 2]] }
    for (const restore of [
      null,
      {},
      { base: 'open', ops: [] },
      { base: 'hidden' },
      { base: 'hidden', ops: {} },
      { base: 'hidden', ops: [], extra: 1 },
      { base: 'hidden', ops: [{ ...good, mode: 'peek' }] },
      { base: 'hidden', ops: [{ ...good, rects: [[1, 1]] }] },
      { base: 'hidden', ops: [{ ...good, note: 'x' }] },
      { base: 'hidden', ops: [{ mode: 'reveal', shape: 'room', room: 'nowhere' }] },
    ])
      await expect(on.fog(c, scene.id, { restore })).rejects.toThrow(/Invalid request/)
    await expect(
      on.fog(c, scene.id, { restore: { base: 'hidden', ops: Array(501).fill(good) } }),
    ).rejects.toThrow(/Fog is full/)
    const op = { restore: { base: 'revealed', ops: [] } }
    for (const actor of [player, outsider, otherDm]) {
      await asUser(actor)
      await expect(on.fog(c, scene.id, op)).rejects.toThrow(/Forbidden/)
    }
    await asAnon()
    await expect(on.fog(c, scene.id, op)).rejects.toThrow(/permission denied/)
  })
})

describe('RYT-281 miniatures on the table', () => {
  const screen = { diagonal_in: 55, px_w: 3840, px_h: 2160, base_mm: 25, fine: 1 }
  it('keeps which tokens are miniatures with the table, for the DM to change', async () => {
    const { on, c } = await fight()
    for (const minis of ['none', 'party', 'all'])
      expect((await on.live(c, { screen: { ...screen, minis } })).screen).toMatchObject({
        minis,
      })
    for (const minis of ['some', null, true])
      await expect(on.live(c, { screen: { ...screen, minis } })).rejects.toThrow(/Invalid request/)
    await asUser(player)
    await expect(on.live(c, { screen: { ...screen, minis: 'none' } })).rejects.toThrow(/Forbidden/)
  })
})

describe('RYT-280 access', () => {
  it('nobody calls the helpers from outside', async () => {
    const { c, scene } = await fight()
    for (const enter of [() => asUser(dm), () => asUser(player), () => asUser(outsider), asAnon]) {
      await enter()
      await expect(
        db.query('select private.tabletop_uncovered_tokens(s) from public.tabletop_scenes s'),
      ).rejects.toThrow(/permission denied/)
    }
    for (const actor of [outsider, otherDm]) {
      await asUser(actor)
      await expect(pub.view(c, scene.id)).rejects.toThrow(/Forbidden/)
    }
    await asAnon()
    await expect(pub.view(c, scene.id)).rejects.toThrow(/permission denied/)
  })
})
