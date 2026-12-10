import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// Crónicas Hilos map arrangements: arrange_chronicle_map moves people, zones, plot cards and notes
// in one transaction, carries what stands inside a moved zone (hidden elements too, without
// revealing them) and undo_chronicle_arrangement reverts it as one step.
const db = new PGlite()
type Json = Record<string, unknown>
type Element = Json & { id: string; revision: number }
type Place = { person_id: string; x: number; y: number; revision: number; removed?: boolean }
type Arranged = {
  arrangement: string
  people: Place[]
  zones: (Element & { x: number; y: number; width: number; height: number })[]
  plots: (Element & { x: number; y: number; people: string[] })[]
  stickies: (Element & { x: number; y: number })[]
}
type MapData = {
  revision: number
  zones: (Element & { x: number; y: number; width: number; height: number })[]
  plots: (Element & { x: number; y: number })[]
  stickies: (Element & { x: number; y: number })[]
  positions: Place[]
}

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

let dmA: string, playerA: string, playerA2: string, dmB: string, outsider: string, inactive: string
let campaignA: string, campaignB: string

const rpc =
  (name: string) =>
  (id: string, revision: number | null, payload: Json, c = campaignA) =>
    scalar<Element & Json>(`select public.${name}($1, $2, $3, $4) result`, [
      c,
      id,
      revision,
      JSON.stringify(payload),
    ])
const savePerson = rpc('save_chronicle_person')
const saveZone = rpc('save_chronicle_zone')
const saveSticky = rpc('save_chronicle_sticky')
const savePlot = rpc('save_chronicle_plot')
const personPayload = (name: string, extra: Json = {}) => ({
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
const zonePayload = (name: string, x: number, y: number, width: number, height: number) => ({
  name,
  colour: '#336699',
  x,
  y,
  width,
  height,
})
const stickyPayload = (x: number, y: number, extra: Json = {}) => ({
  person_id: null,
  thread_id: null,
  x,
  y,
  colour: 'yellow',
  body: 'A note',
  picture_id: null,
  folded: false,
  dm_only: false,
  ...extra,
})
const plotPayload = (x: number, y: number, extra: Json = {}) => ({
  body: 'Who stole the crown?',
  people: [],
  from_episode: 1,
  closed_episode: null,
  x,
  y,
  dm_only: false,
  ...extra,
})
const move = (items: Json[], c = campaignA) =>
  scalar<Place[]>('select public.move_chronicle_people($1, $2) result', [c, JSON.stringify(items)])
const arrange = (payload: unknown, c = campaignA) =>
  scalar<Arranged>('select public.arrange_chronicle_map($1, $2) result', [
    c,
    JSON.stringify(payload),
  ])
const undo = (arrangement: string, c = campaignA) =>
  scalar<Arranged>('select public.undo_chronicle_arrangement($1, $2) result', [c, arrangement])
const map = (c = campaignA) =>
  scalar<MapData>("select public.get_chronicle_map($1, 'es') result", [c])

/** The whole map as the DM sees it, keyed by id. */
async function dmView() {
  await asUser(dmA)
  const view = await map()
  const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((i) => [i.id, i]))
  return {
    view,
    people: new Map(view.positions.map((p) => [p.person_id, p])),
    zones: byId(view.zones),
    plots: byId(view.plots),
    stickies: byId(view.stickies),
  }
}
const point = (item: { x: number; y: number } | undefined) => ({ x: item?.x, y: item?.y })

// The board for the carry tests: one visible zone with a visible person, a DM-only person with a
// note on them, a loose note and a plot card inside it, and a person outside every zone.
const andy = randomUUID()
const bea = randomUUID()
const spy = randomUUID()
const outside = randomUUID()
const hall = randomUUID()
const vault = randomUUID()
const spyNote = randomUUID()
const looseNote = randomUUID()
const andyNote = randomUUID()
const plot = randomUUID()
const secretPlot = randomUUID()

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
  await asSystem()
  await db.query(
    "insert into public.campaign_members (campaign_id, user_id, role, active) values ($1, $2, 'player', false)",
    [campaignA, inactive],
  )
  await asUser(dmA)
  await db.query('select public.set_campaign_modules($1, $2)', [campaignA, ['chronicles']])
  await asUser(dmB)
  await db.query('select public.set_campaign_modules($1, $2)', [campaignB, ['chronicles']])

  await asUser(dmA)
  await savePerson(andy, null, personPayload('Andy'))
  await savePerson(bea, null, personPayload('Bea'))
  await savePerson(spy, null, personPayload('Shadow Weaver', { dm_only: true, size: 3 }))
  await savePerson(outside, null, personPayload('Wanderer'))
  await saveZone(hall, null, zonePayload('Great hall', 0, 0, 400, 300))
  // A DM-only zone far away from the hall.
  await saveZone(vault, null, zonePayload('Vault', 2000, 2000, 300, 300))
  await scalar('select public.set_chronicle_zone_secret($1, $2, 1, true) result', [
    campaignA,
    vault,
  ])
  await move([
    { person_id: andy, x: 100, y: 100, revision: null },
    { person_id: spy, x: 200, y: 50, revision: null },
    { person_id: outside, x: 900, y: 900, revision: null },
  ])
  await saveSticky(spyNote, null, stickyPayload(220, 150, { person_id: spy }))
  await saveSticky(looseNote, null, stickyPayload(10, 10))
  // Andy's note sits outside the hall; it follows Andy anyway.
  await saveSticky(andyNote, null, stickyPayload(600, 100, { person_id: andy }))
  await savePlot(plot, null, plotPayload(10, 200, { people: [andy, spy] }))
  await savePlot(secretPlot, null, plotPayload(20, 220, { dm_only: true }))
}, 180000)
afterAll(() => db.close())

describe('chronicle map arrangements', () => {
  it('keeps arrangements closed to clients and anon out of both functions', async () => {
    await asUser(dmA)
    await refused('select * from private.chronicle_arrangements')
    await refused("select private.chronicle_arrange_item('{}', 'zone')")
    await refused("select private.chronicle_arrange_write($1, 'zone', $2, '{}')", [campaignA, hall])
    await asAnon()
    await refused('select public.arrange_chronicle_map($1, $2)', [
      campaignA,
      JSON.stringify({ people: [{ person_id: andy, x: 1, y: 1, revision: 1 }] }),
    ])
    await refused('select public.undo_chronicle_arrangement($1, $2)', [campaignA, randomUUID()])
  })

  it('refuses outsiders and the DM of another campaign', async () => {
    await asUser(dmA)
    const first = await dmView()
    const zoneRevision = first.zones.get(hall)!.revision
    const payload = {
      zones: [
        { id: hall, x: 5, y: 5, width: 400, height: 300, revision: zoneRevision, carry: 'shift' },
      ],
    }
    for (const who of [outsider, dmB]) {
      await asUser(who)
      await refused('select public.arrange_chronicle_map($1, $2)', [
        campaignA,
        JSON.stringify(payload),
      ])
      await refused('select public.undo_chronicle_arrangement($1, $2)', [campaignA, randomUUID()])
    }
    // Their own campaign cannot reach campaign A's elements.
    await asUser(dmB)
    await expect(arrange(payload, campaignB)).rejects.toThrow(/Unavailable/)
    await expect(
      arrange({ people: [{ person_id: andy, x: 1, y: 1, revision: 1 }] }, campaignB),
    ).rejects.toThrow(/Unavailable/)
    const after = await dmView()
    expect(point(after.zones.get(hall))).toEqual({ x: 0, y: 0 })
  })

  it('never lets a Player name what is hidden from them', async () => {
    const { zones, plots, stickies, people } = await dmView()
    await asUser(playerA)
    const attempts = [
      { people: [{ person_id: spy, x: 1, y: 1, revision: people.get(spy)!.revision }] },
      {
        zones: [
          {
            id: vault,
            x: 0,
            y: 0,
            width: 300,
            height: 300,
            revision: zones.get(vault)!.revision,
            carry: 'none',
          },
        ],
      },
      { plots: [{ id: secretPlot, x: 1, y: 1, revision: plots.get(secretPlot)!.revision }] },
      { stickies: [{ id: spyNote, x: 1, y: 1, revision: stickies.get(spyNote)!.revision }] },
      { plots: [{ id: randomUUID(), x: 1, y: 1, revision: 1 }] },
    ]
    for (const payload of attempts)
      await expect(
        arrange({
          ...payload,
          people: [
            ...((payload as { people?: unknown[] }).people ?? []),
            { person_id: andy, x: 0, y: 0, revision: people.get(andy)!.revision },
          ],
        }),
      ).rejects.toThrow(/Unavailable/)
    // Nothing moved, Andy included.
    const after = await dmView()
    expect(point(after.people.get(andy))).toEqual({ x: 100, y: 100 })
    expect(after.zones.get(vault)!.revision).toBe(zones.get(vault)!.revision)
    // The guard trigger answers Unavailable too, should anything reach a DM-only zone.
    await asUser(playerA)
    await expect(
      saveZone(vault, zones.get(vault)!.revision, zonePayload('Vault', 0, 0, 300, 300)),
    ).rejects.toThrow(/Unavailable/)
  })

  it('validates the payload strictly', async () => {
    const { zones, people } = await dmView()
    const zone = (extra: Json = {}) => ({
      id: hall,
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      revision: zones.get(hall)!.revision,
      carry: 'none',
      ...extra,
    })
    const many = Array.from({ length: 2001 }, () => ({
      id: randomUUID(),
      x: 0,
      y: 0,
      revision: 1,
    }))
    const bad: unknown[] = [
      [],
      null,
      {},
      { people: [] },
      { people: null },
      { extra: [] },
      { zones: [zone(), zone()] },
      {
        people: [
          { person_id: andy, x: 1, y: 1, revision: people.get(andy)!.revision },
          { person_id: andy, x: 2, y: 2, revision: people.get(andy)!.revision },
        ],
      },
      { plots: many },
      { zones: [zone({ width: 10 })] },
      { zones: [zone({ height: 30000 })] },
      { zones: [zone({ carry: 'drag' })] },
      { zones: [zone({ carry: undefined })] },
      { zones: [zone({ revision: null })] },
      { zones: [zone({ revision: '1' })] },
      { zones: [zone({ x: '1' })] },
      { zones: [zone({ x: 1e7 })] },
      { zones: [zone({ colour: '#000000' })] },
      { zones: [{ ...zone(), id: 'not-a-uuid' }] },
      { people: [{ person_id: andy, x: 1, y: 1 }] },
      { plots: [{ id: plot, x: 1, y: 1, revision: null }] },
      { stickies: ['nope'] },
    ]
    await asUser(dmA)
    for (const payload of bad) await expect(arrange(payload)).rejects.toThrow(/Invalid request/)
  })

  it('carries a DM-only person inside a zone a Player scales, without a trace in the result', async () => {
    const before = await dmView()
    const hallRevision = before.zones.get(hall)!.revision
    await asUser(playerA)
    const signal = (await map()).revision
    const result = await arrange({
      zones: [
        {
          id: hall,
          x: 1000,
          y: 1000,
          width: 800,
          height: 600,
          revision: hallRevision,
          carry: 'scale',
        },
      ],
    })
    const text = JSON.stringify(result)
    for (const secret of [spy, spyNote, secretPlot, 'Shadow Weaver'])
      expect(text).not.toContain(secret)
    expect(result.zones.map((z) => z.id)).toEqual([hall])
    expect(result.people.map((p) => p.person_id)).toEqual([andy])
    expect(result.plots.map((p) => p.id)).toEqual([plot])
    // The Player's plot card does not name the hidden person either.
    expect(result.plots[0]!.people).toEqual([andy])
    expect(result.stickies.map((s) => s.id).sort()).toEqual([andyNote, looseNote].sort())
    expect(typeof result.arrangement).toBe('string')
    expect((await map()).revision).toBeGreaterThan(signal)

    const after = await dmView()
    // Anchors map from (0, 0, 400, 300) into (1000, 1000, 800, 600): twice the size.
    // Andy (size 2): anchor (166, 129) -> (1332, 1258), top-left (1266, 1229).
    expect(point(after.people.get(andy))).toEqual({ x: 1266, y: 1229 })
    // The spy (size 3, mark 76): anchor (266, 88) -> (1532, 1176), top-left (1466, 1138).
    expect(point(after.people.get(spy))).toEqual({ x: 1466, y: 1138 })
    expect(after.people.get(spy)!.revision).toBe(before.people.get(spy)!.revision + 1)
    // The spy's note follows the spy: + (1266, 1088).
    expect(point(after.stickies.get(spyNote))).toEqual({ x: 1486, y: 1238 })
    // Andy's note, outside the hall, follows Andy: + (1166, 1129).
    expect(point(after.stickies.get(andyNote))).toEqual({ x: 1766, y: 1229 })
    // The loose note: anchor (90, 50) -> (1180, 1100), top-left (1100, 1060).
    expect(point(after.stickies.get(looseNote))).toEqual({ x: 1100, y: 1060 })
    // Plot cards: anchors (128, 240) and (138, 260) -> (1256, 1480) and (1276, 1520).
    expect(point(after.plots.get(plot))).toEqual({ x: 1138, y: 1440 })
    expect(point(after.plots.get(secretPlot))).toEqual({ x: 1158, y: 1480 })
    // Outside every zone: untouched.
    expect(point(after.people.get(outside))).toEqual({ x: 900, y: 900 })
    expect(after.people.get(outside)!.revision).toBe(before.people.get(outside)!.revision)
    expect(after.zones.get(hall)).toMatchObject({
      x: 1000,
      y: 1000,
      width: 800,
      height: 600,
      revision: hallRevision + 1,
      updated_by: { id: playerA, name: 'playera' },
    })
  })

  it('shifts visible and hidden contents, never carries a named element twice', async () => {
    const before = await dmView()
    await asUser(playerA)
    const result = await arrange({
      zones: [
        {
          id: hall,
          x: 1100,
          y: 950,
          width: 800,
          height: 600,
          revision: before.zones.get(hall)!.revision,
          carry: 'shift',
        },
      ],
      people: [{ person_id: andy, x: 1300, y: 1300, revision: before.people.get(andy)!.revision }],
      stickies: [
        { id: looseNote, x: 1110, y: 1070, revision: before.stickies.get(looseNote)!.revision },
      ],
    })
    expect(JSON.stringify(result)).not.toContain(spy)
    const after = await dmView()
    // Named: exactly where sent.
    expect(point(after.people.get(andy))).toEqual({ x: 1300, y: 1300 })
    expect(point(after.stickies.get(looseNote))).toEqual({ x: 1110, y: 1070 })
    // Carried by (+100, -50): the hidden person, the plot cards.
    expect(point(after.people.get(spy))).toEqual({ x: 1566, y: 1088 })
    expect(point(after.plots.get(plot))).toEqual({ x: 1238, y: 1390 })
    expect(point(after.plots.get(secretPlot))).toEqual({ x: 1258, y: 1430 })
    // Notes on people follow their person: Andy moved (+34, +71), the spy (+100, -50).
    expect(point(after.stickies.get(andyNote))).toEqual({ x: 1800, y: 1300 })
    expect(point(after.stickies.get(spyNote))).toEqual({ x: 1586, y: 1188 })
  })

  it('leaves what stands in a nested zone that is not moved', async () => {
    await asUser(dmA)
    const inner = randomUUID()
    const camp = randomUUID()
    const big = randomUUID()
    await saveZone(big, null, zonePayload('Valley', -5000, -5000, 2000, 2000))
    await saveZone(inner, null, zonePayload('Camp', -4900, -4900, 500, 500))
    await savePerson(camp, null, personPayload('Camper'))
    await move([{ person_id: camp, x: -4800, y: -4800, revision: null }])
    await arrange({
      zones: [
        { id: big, x: -4000, y: -5000, width: 2000, height: 2000, revision: 1, carry: 'shift' },
      ],
    })
    const after = await dmView()
    expect(point(after.people.get(camp))).toEqual({ x: -4800, y: -4800 })
    expect(point(after.zones.get(inner))).toEqual({ x: -4900, y: -4900 })
  })

  it('refuses a stale revision and changes nothing', async () => {
    const before = await dmView()
    await asUser(playerA)
    await expect(
      arrange({
        zones: [
          {
            id: hall,
            x: 0,
            y: 0,
            width: 400,
            height: 300,
            revision: before.zones.get(hall)!.revision,
            carry: 'scale',
          },
        ],
        plots: [{ id: plot, x: 5, y: 5, revision: before.plots.get(plot)!.revision - 1 }],
      }),
    ).rejects.toThrow(/Stale revision/)
    await expect(
      arrange({ people: [{ person_id: bea, x: 5, y: 5, revision: 3 }] }),
    ).rejects.toThrow(/Stale revision/)
    await expect(
      arrange({ people: [{ person_id: andy, x: 5, y: 5, revision: null }] }),
    ).rejects.toThrow(/Stale revision/)
    const after = await dmView()
    for (const kind of ['zones', 'plots', 'stickies'] as const)
      for (const [id, item] of before[kind])
        expect(after[kind].get(id), `${kind} ${id}`).toMatchObject({
          x: item.x,
          y: item.y,
          revision: item.revision,
        })
    expect(after.view.positions).toEqual(before.view.positions)
  })

  it('undoes everything as one step and redoes it by undoing the undo', async () => {
    const before = await dmView()
    await asUser(playerA)
    const done = await arrange({
      zones: [
        {
          id: hall,
          x: 0,
          y: 0,
          width: 400,
          height: 300,
          revision: before.zones.get(hall)!.revision,
          carry: 'scale',
        },
      ],
      // Bea gets a place for the first time.
      people: [{ person_id: bea, x: 50, y: 60, revision: null }],
    })
    expect(done.people.find((p) => p.person_id === bea)).toMatchObject({
      x: 50,
      y: 60,
      revision: 1,
    })
    const moved = await dmView()

    await asUser(playerA)
    const undone = await undo(done.arrangement)
    expect(undone.arrangement).not.toBe(done.arrangement)
    expect(JSON.stringify(undone)).not.toContain(spy)
    expect(undone.people.find((p) => p.person_id === bea)).toEqual({
      person_id: bea,
      removed: true,
    })
    let now = await dmView()
    for (const kind of ['zones', 'plots', 'stickies'] as const)
      for (const [id, item] of before[kind])
        expect(point(now[kind].get(id)), `${kind} ${id}`).toEqual(point(item))
    expect(now.zones.get(hall)).toMatchObject({ width: 800, height: 600 })
    for (const [id, item] of before.people) expect(point(now.people.get(id))).toEqual(point(item))
    expect(now.people.has(bea)).toBe(false)
    // An undone arrangement cannot be undone again: its elements moved since.
    await asUser(playerA)
    await expect(undo(done.arrangement)).rejects.toThrow(/Stale revision/)

    const redone = await undo(undone.arrangement)
    now = await dmView()
    for (const kind of ['zones', 'plots', 'stickies'] as const)
      for (const [id, item] of moved[kind])
        expect(point(now[kind].get(id)), `${kind} ${id}`).toEqual(point(item))
    for (const [id, item] of moved.people) expect(point(now.people.get(id))).toEqual(point(item))
    expect(redone.people.find((p) => p.person_id === bea)).toMatchObject({ x: 50, y: 60 })
    expect(now.zones.get(hall)).toMatchObject({ width: 400, height: 300 })
  })

  it('lets only the author or the DM undo, and refuses an undo after a later move', async () => {
    const before = await dmView()
    await asUser(playerA)
    const done = await arrange({
      people: [{ person_id: andy, x: 10, y: 10, revision: before.people.get(andy)!.revision }],
      plots: [{ id: plot, x: 30, y: 30, revision: before.plots.get(plot)!.revision }],
    })
    await asUser(playerA2)
    await expect(undo(done.arrangement)).rejects.toThrow(/Unavailable/)
    await expect(undo(randomUUID())).rejects.toThrow(/Unavailable/)
    await asUser(dmB)
    await refused(
      'select public.undo_chronicle_arrangement($1, $2)',
      [campaignB, done.arrangement],
      /Unavailable/,
    )
    await asUser(dmA)
    await undo(done.arrangement)
    let now = await dmView()
    expect(point(now.people.get(andy))).toEqual(point(before.people.get(andy)))
    expect(point(now.plots.get(plot))).toEqual(point(before.plots.get(plot)))

    // Someone moves a touched person afterwards: the undo is refused whole.
    await asUser(playerA)
    const second = await arrange({
      people: [{ person_id: andy, x: 20, y: 20, revision: now.people.get(andy)!.revision }],
      plots: [{ id: plot, x: 40, y: 40, revision: now.plots.get(plot)!.revision }],
    })
    await asUser(playerA2)
    await move([{ person_id: andy, x: 25, y: 25, revision: now.people.get(andy)!.revision + 1 }])
    await asUser(playerA)
    await expect(undo(second.arrangement)).rejects.toThrow(/Stale revision/)
    now = await dmView()
    expect(point(now.people.get(andy))).toEqual({ x: 25, y: 25 })
    expect(point(now.plots.get(plot))).toEqual({ x: 40, y: 40 })

    // An element deleted since is skipped.
    await asUser(playerA)
    const temp = randomUUID()
    await saveSticky(temp, null, stickyPayload(-300, -300))
    const third = await arrange({
      stickies: [{ id: temp, x: -310, y: -310, revision: 1 }],
      plots: [{ id: plot, x: 45, y: 45, revision: now.plots.get(plot)!.revision }],
    })
    await scalar('select public.delete_chronicle_sticky($1, $2, 2) result', [campaignA, temp])
    const reverted = await undo(third.arrangement)
    expect(reverted.stickies).toEqual([])
    now = await dmView()
    expect(point(now.plots.get(plot))).toEqual({ x: 40, y: 40 })
  })

  it('lets the DM arrange DM-only elements and signals only what Players can see', async () => {
    const before = await dmView()
    await asUser(dmA)
    const signal = (await map()).revision
    const hidden = await arrange({
      zones: [
        {
          id: vault,
          x: 2100,
          y: 2000,
          width: 300,
          height: 300,
          revision: before.zones.get(vault)!.revision,
          carry: 'shift',
        },
      ],
      people: [{ person_id: spy, x: 2150, y: 2050, revision: before.people.get(spy)!.revision }],
      plots: [
        { id: secretPlot, x: 2200, y: 2200, revision: before.plots.get(secretPlot)!.revision },
      ],
    })
    expect(hidden.zones.map((z) => z.id)).toEqual([vault])
    expect(hidden.people.map((p) => p.person_id)).toEqual([spy])
    // The spy's note followed the spy, still hidden.
    expect(hidden.stickies.map((s) => s.id)).toEqual([spyNote])
    expect((await map()).revision).toBe(signal)
    // A Player cannot undo the DM's arrangement; the DM can, DM-only zone included.
    await asUser(playerA)
    await expect(undo(hidden.arrangement)).rejects.toThrow(/Unavailable/)
    await asUser(dmA)
    const back = await undo(hidden.arrangement)
    expect(back.zones.map((z) => z.id)).toEqual([vault])
    const now = await dmView()
    expect(now.zones.get(vault)).toMatchObject({ x: 2000, y: 2000, width: 300, height: 300 })
    for (const [kind, id] of [
      ['people', spy],
      ['plots', secretPlot],
      ['stickies', spyNote],
    ] as const) {
      const was = kind === 'people' ? before.people.get(id) : before[kind].get(id)
      const is = kind === 'people' ? now.people.get(id) : now[kind].get(id)
      expect(point(is), `${kind} ${id}`).toEqual(point(was))
    }
    expect((await map()).revision).toBe(signal)
  })

  it('keeps the newest 30 arrangements of a campaign', async () => {
    await asUser(dmA)
    let revision = (await dmView()).people.get(outside)!.revision
    await asUser(dmA)
    const ids: string[] = []
    for (let i = 0; i < 32; i++) {
      const done = await arrange({
        people: [{ person_id: outside, x: 901 + i, y: 900, revision }],
      })
      ids.push(done.arrangement)
      revision = done.people[0]!.revision
    }
    await asSystem()
    const kept = await scalar<string[]>(
      'select array_agg(a.id::text) result from private.chronicle_arrangements a where a.campaign_id = $1',
      [campaignA],
    )
    expect(kept).toHaveLength(30)
    expect(kept).toEqual(expect.arrayContaining(ids.slice(-30)))
    expect(kept).not.toContain(ids[0])
    await asUser(dmA)
    await expect(undo(ids[0]!)).rejects.toThrow(/Unavailable/)
    await undo(ids.at(-1)!)
    expect(point((await dmView()).people.get(outside))).toEqual({ x: 931, y: 900 })
  })

  it('clears a deleted account from arrangement authors', async () => {
    await asSystem()
    const def = await scalar<string>(
      "select pg_get_functiondef('public.delete_my_account(text,uuid)'::regprocedure) result",
    )
    expect(def).toContain('private.chronicle_arrangements set author = null where author = viewer')
  })

  it('places what a Player sees by the zones they see, and hidden elements by all zones', async () => {
    const yard = randomUUID()
    const den = randomUUID()
    const guard = randomUUID()
    const lurker = randomUUID()
    await asUser(dmA)
    await saveZone(yard, null, zonePayload('Yard', 5000, 0, 1000, 1000))
    await saveZone(den, null, zonePayload('Den', 5100, 100, 300, 300))
    await scalar('select public.set_chronicle_zone_secret($1, $2, 1, true) result', [
      campaignA,
      den,
    ])
    await savePerson(guard, null, personPayload('Guard'))
    await savePerson(lurker, null, personPayload('Lurker', { dm_only: true }))
    // Both stand in the hidden den, inside the yard.
    await move([
      { person_id: guard, x: 5150, y: 150, revision: null },
      { person_id: lurker, x: 5200, y: 200, revision: null },
    ])
    await asUser(playerA)
    const result = await arrange({
      zones: [{ id: yard, x: 5500, y: 0, width: 1000, height: 1000, revision: 1, carry: 'shift' }],
    })
    expect(result.people.map((p) => p.person_id)).toEqual([guard])
    for (const secret of [den, lurker, 'Lurker'])
      expect(JSON.stringify(result)).not.toContain(secret)
    const after = await dmView()
    // The visible guard follows the yard, as the Player sees it.
    expect(point(after.people.get(guard))).toEqual({ x: 5650, y: 150 })
    // The hidden lurker stays with the hidden den, which nobody moved.
    expect(point(after.people.get(lurker))).toEqual({ x: 5200, y: 200 })
    expect(after.zones.get(den)).toMatchObject({ x: 5100, y: 100, revision: 2 })
  })

  it('skips in a Player’s undo a hidden element the DM changed since', async () => {
    const court = randomUUID()
    const herald = randomUUID()
    const mole = randomUUID()
    await asUser(dmA)
    await saveZone(court, null, zonePayload('Court', 8000, 0, 400, 300))
    await savePerson(herald, null, personPayload('Herald'))
    await savePerson(mole, null, personPayload('Mole', { dm_only: true }))
    await move([
      { person_id: herald, x: 8100, y: 100, revision: null },
      { person_id: mole, x: 8200, y: 50, revision: null },
    ])
    await asUser(playerA)
    const done = await arrange({
      zones: [{ id: court, x: 8100, y: 0, width: 400, height: 300, revision: 1, carry: 'shift' }],
    })
    let now = await dmView()
    expect(point(now.people.get(mole))).toEqual({ x: 8300, y: 50 })
    await asUser(dmA)
    await move([{ person_id: mole, x: 9000, y: 900, revision: 2 }])
    await asUser(playerA)
    const back = await undo(done.arrangement)
    expect(JSON.stringify(back)).not.toContain(mole)
    now = await dmView()
    expect(point(now.zones.get(court))).toEqual({ x: 8000, y: 0 })
    expect(point(now.people.get(herald))).toEqual({ x: 8100, y: 100 })
    // Left where the DM put it.
    expect(point(now.people.get(mole))).toEqual({ x: 9000, y: 900 })
    expect(now.people.get(mole)!.revision).toBe(3)
  })

  it('records nothing and returns no arrangement when nothing moves', async () => {
    await asUser(dmA)
    const at = (await dmView()).people.get(outside)!
    await asSystem()
    const count = () =>
      scalar<number>(
        'select count(*)::int result from private.chronicle_arrangements a where a.campaign_id = $1',
        [campaignA],
      )
    const rows = await count()
    const newest = await scalar<string>(
      'select a.id::text result from private.chronicle_arrangements a where a.campaign_id = $1 order by a.created_at desc limit 1',
      [campaignA],
    )
    await asUser(playerA)
    const signal = (await map()).revision
    const result = await arrange({
      people: [{ person_id: outside, x: at.x, y: at.y, revision: at.revision }],
    })
    expect(result).toEqual({ arrangement: null, people: [], zones: [], plots: [], stickies: [] })
    expect((await map()).revision).toBe(signal)
    await asSystem()
    expect(await count()).toBe(rows)
    expect(
      await scalar<string>(
        'select a.id::text result from private.chronicle_arrangements a where a.campaign_id = $1 order by a.created_at desc limit 1',
        [campaignA],
      ),
    ).toBe(newest)
  })

  // delete_my_account writes as the system (it clears the JWT subject first), so the DM-only zone
  // guard lets it clear the Player as the zone's author.
  it('deletes the account of a Player who made a zone the DM hid later', async () => {
    const leaver = await user('leaver')
    await join(campaignA, dmA, leaver)
    const lodge = randomUUID()
    await asUser(leaver)
    await saveZone(lodge, null, zonePayload('Lodge', -9000, -9000, 300, 300))
    const made = await arrange({
      zones: [
        { id: lodge, x: -9100, y: -9000, width: 300, height: 300, revision: 1, carry: 'none' },
      ],
    })
    await asUser(dmA)
    await scalar('select public.set_chronicle_zone_secret($1, $2, 2, true) result', [
      campaignA,
      lodge,
    ])
    // The guard still refuses a real edit by a Player.
    await asUser(playerA)
    await expect(saveZone(lodge, 3, zonePayload('Lodge', 0, 0, 300, 300))).rejects.toThrow(
      /Unavailable/,
    )
    await asUser(leaver)
    const key = randomUUID()
    await db.query('select public.prepare_account_deletion($1)', [key])
    await db.query("select public.delete_my_account('DELETE', $1)", [key])
    await asSystem()
    expect(
      (
        await db.query(
          'select z.created_by, z.dm_only, z.revision from public.chronicle_zones z where z.id = $1',
          [lodge],
        )
      ).rows,
    ).toEqual([{ created_by: null, dm_only: true, revision: 3 }])
    expect(
      (
        await db.query('select a.author from private.chronicle_arrangements a where a.id = $1', [
          made.arrangement,
        ])
      ).rows,
    ).toEqual([{ author: null }])
  })

  it('refuses inactive members, and Players once the DM switches the module off', async () => {
    const payload = JSON.stringify({ people: [{ person_id: andy, x: 1, y: 1, revision: 1 }] })
    await asUser(inactive)
    await refused('select public.arrange_chronicle_map($1, $2)', [campaignA, payload])
    await refused('select public.undo_chronicle_arrangement($1, $2)', [campaignA, randomUUID()])
    await asUser(dmA)
    await db.query('select public.set_campaign_modules($1, $2)', [campaignA, []])
    await asUser(playerA)
    await refused('select public.arrange_chronicle_map($1, $2)', [campaignA, payload])
    await refused('select public.undo_chronicle_arrangement($1, $2)', [campaignA, randomUUID()])
    // The DM keeps the map.
    await asUser(dmA)
    const at = (await dmView()).people.get(andy)!
    const done = await arrange({
      people: [{ person_id: andy, x: at.x + 1, y: at.y, revision: at.revision }],
    })
    await undo(done.arrangement)
    await db.query('select public.set_campaign_modules($1, $2)', [campaignA, ['chronicles']])
  })
})

// 20270125120000: equal zones go to the lower id (as the map's zoneAt), and a plot card standing in
// no zone follows the zone where most of its people stand. Each test builds its own board far from
// the others (x from 40000), so no earlier zone holds any of its anchors.
describe('chronicle map carry rules', () => {
  async function zone(
    x: number,
    y: number,
    width: number,
    height: number,
    id: string = randomUUID(),
  ) {
    await asUser(dmA)
    await saveZone(id, null, zonePayload('Zone', x, y, width, height))
    return id
  }
  async function hide(id: string) {
    await asUser(dmA)
    const { zones } = await dmView()
    await scalar('select public.set_chronicle_zone_secret($1, $2, $3, true) result', [
      campaignA,
      id,
      zones.get(id)!.revision,
    ])
  }
  async function person(x: number, y: number, extra: Json = {}) {
    const id = randomUUID()
    await asUser(dmA)
    await savePerson(id, null, personPayload('Someone', extra))
    await move([{ person_id: id, x, y, revision: null }])
    return id
  }
  async function plotCard(x: number, y: number, people: string[], extra: Json = {}) {
    const id = randomUUID()
    await asUser(dmA)
    await savePlot(id, null, plotPayload(x, y, { people, ...extra }))
    return id
  }
  /** Shifts zones by (dx, dy) with carry 'shift', as `who`. */
  async function shift(who: string, moves: [string, number, number][]) {
    const { zones } = await dmView()
    await asUser(who)
    return arrange({
      zones: moves.map(([id, dx, dy]) => {
        const z = zones.get(id)!
        return {
          id,
          x: z.x + dx,
          y: z.y + dy,
          width: z.width,
          height: z.height,
          revision: z.revision,
          carry: 'shift',
        }
      }),
    })
  }

  it('keeps the carry helpers closed to clients', async () => {
    for (const sql of [
      'select private.chronicle_zone_at($1, 0, 0, false)',
      "select private.chronicle_zone_delta($1, 0, 0, '{}')",
      "select private.chronicle_carry_delta($1, 0, 0, '{}', false)",
      "select private.chronicle_plot_carry_delta($1, $1, 0, 0, '{}', true)",
    ]) {
      await asUser(dmA)
      await refused(sql, [campaignA], /permission denied/)
      await asAnon()
      await refused(sql, [campaignA], /permission denied/)
    }
  })

  it('orders uuids as the map orders their text', async () => {
    const ids = Array.from({ length: 200 }, () => randomUUID())
    await asSystem()
    const sorted = await scalar<string[]>(
      'select array_agg(i::text order by i::uuid) result from unnest($1::text[]) i',
      [ids],
    )
    expect(sorted).toEqual([...ids].sort())
  })

  it('gives a point in two equal zones to the lower id, not the older zone', async () => {
    const [low, high] = [randomUUID(), randomUUID()].sort() as [string, string]
    // The higher id is made first, so the old rule (oldest first) would have picked it.
    await zone(40000, 0, 520, 360, high)
    await zone(40200, 0, 520, 360, low)
    const inBoth = await person(40300, 100)
    const card = await plotCard(40250, 200, [])
    await shift(dmA, [
      [high, 0, 1000],
      [low, 0, 2000],
    ])
    const after = await dmView()
    expect(point(after.people.get(inBoth))).toEqual({ x: 40300, y: 2100 })
    expect(point(after.plots.get(card))).toEqual({ x: 40250, y: 2200 })
  })

  it('carries a plot card outside every zone with the zone of most of its people', async () => {
    const a = await zone(42000, 0, 600, 400)
    const b = await zone(43000, 0, 600, 400)
    const a1 = await person(42100, 100)
    const a2 = await person(42300, 200)
    const b1 = await person(43100, 100)
    const wanderer = await person(44000, 1000)
    const unplaced = randomUUID()
    await asUser(dmA)
    await savePerson(unplaced, null, personPayload('Unplaced'))
    // Anchors (42618, 640) and (44618, 640): in no zone.
    const between = await plotCard(42500, 600, [a1, a2, b1, unplaced])
    const astray = await plotCard(44500, 600, [wanderer, unplaced])
    // The anchor rule comes first: this card stands in B, though its people stand in A.
    const onB = await plotCard(43000, 300, [a1, a2])
    const result = await shift(playerA, [
      [a, 100, 50],
      [b, 10, 1000],
    ])
    expect(result.plots.map((p) => p.id).sort()).toEqual([between, onB].sort())
    const after = await dmView()
    expect(point(after.plots.get(between))).toEqual({ x: 42600, y: 650 })
    expect(point(after.plots.get(onB))).toEqual({ x: 43010, y: 1300 })
    expect(point(after.plots.get(astray))).toEqual({ x: 44500, y: 600 })
  })

  it('breaks a tie between zones by the smaller zone, then the lower id', async () => {
    const c = await zone(45000, 0, 600, 400)
    const d = await zone(46000, 0, 500, 300)
    const c1 = await person(45100, 100)
    const d1 = await person(46100, 100)
    const tied = await plotCard(45700, 600, [c1, d1])
    const [low, high] = [randomUUID(), randomUUID()].sort() as [string, string]
    await zone(47000, 2000, 500, 300, high)
    await zone(48000, 2000, 500, 300, low)
    const h1 = await person(47100, 2100)
    const l1 = await person(48100, 2100)
    const even = await plotCard(47600, 2600, [h1, l1])
    await shift(dmA, [
      [c, 100, 0],
      [d, 0, 100],
      [high, 100, 0],
      [low, 0, 100],
    ])
    const after = await dmView()
    expect(point(after.plots.get(tied))).toEqual({ x: 45700, y: 700 })
    expect(point(after.plots.get(even))).toEqual({ x: 47600, y: 2700 })
  })

  it('counts for a visible card only the people and zones Players see; a hidden card counts all', async () => {
    // G (smaller) holds one visible person; H holds one visible and one hidden person.
    const g = await zone(50000, 0, 500, 300)
    const h = await zone(51000, 0, 600, 400)
    const p1 = await person(50100, 100)
    const p2 = await person(51100, 100)
    const hiddenOne = await person(51300, 100, { dm_only: true })
    const seen = await plotCard(50600, 600, [p1, p2, hiddenOne])
    const secret = await plotCard(50700, 700, [p1, p2, hiddenOne], { dm_only: true })
    // A DM-only vault inside a visible ward holds two visible people; W holds one.
    const ward = await zone(52000, 0, 1200, 1000)
    const vaultZone = await zone(52100, 100, 300, 300)
    await hide(vaultZone)
    const w = await zone(54000, 0, 500, 300)
    const p3 = await person(52150, 150)
    const p4 = await person(52250, 200)
    const p5 = await person(54100, 100)
    const seen2 = await plotCard(53500, 1200, [p3, p4, p5])
    const secret2 = await plotCard(53600, 1300, [p3, p4], { dm_only: true })
    const moves: [string, number, number][] = [
      [g, 100, 0],
      [h, 0, 100],
      [ward, 200, 0],
      [w, 0, 200],
    ]

    const result = await shift(playerA, moves)
    const text = JSON.stringify(result)
    for (const hiddenId of [hiddenOne, vaultZone, secret, secret2])
      expect(text).not.toContain(hiddenId)
    let after = await dmView()
    // The Player sees one person in G and one in H: the tie goes to the smaller G.
    expect(point(after.plots.get(seen))).toEqual({ x: 50700, y: 600 })
    // The hidden card counts the hidden person too: H has two.
    expect(point(after.plots.get(secret))).toEqual({ x: 50700, y: 800 })
    // For the Player the vault's people stand in the ward: two against W's one.
    expect(point(after.plots.get(seen2))).toEqual({ x: 53700, y: 1200 })
    // The hidden card goes by the hidden vault, which nobody moved.
    expect(point(after.plots.get(secret2))).toEqual({ x: 53600, y: 1300 })

    await asUser(playerA)
    await undo(result.arrangement)
    // The DM's arrangement lands every card where the Player's did: the visible cards still leave
    // out the hidden person and the vault, so their place reveals neither.
    await shift(dmA, moves)
    after = await dmView()
    expect(point(after.plots.get(seen))).toEqual({ x: 50700, y: 600 })
    expect(point(after.plots.get(secret))).toEqual({ x: 50700, y: 800 })
    expect(point(after.plots.get(seen2))).toEqual({ x: 53700, y: 1200 })
    expect(point(after.plots.get(secret2))).toEqual({ x: 53600, y: 1300 })
  })

  it('places a visible card in the DM’s arrangement by what Players see, even a DM-only zone moved', async () => {
    // K (smaller) holds one visible person; L holds one visible and one hidden person.
    const k = await zone(60000, 0, 500, 300)
    const l = await zone(61000, 0, 600, 400)
    const k1 = await person(60100, 100)
    const l1 = await person(61100, 100)
    const lurking = await person(61300, 100, { dm_only: true })
    const byPeople = await plotCard(60600, 600, [k1, l1, lurking])
    // A DM-only cellar inside a visible manor holds two visible people; O holds one.
    const manor = await zone(62000, 0, 1200, 1000)
    const cellar = await zone(62100, 100, 300, 300)
    await hide(cellar)
    const o = await zone(64000, 0, 500, 300)
    const m1 = await person(62150, 150)
    const m2 = await person(62250, 200)
    const o1 = await person(64100, 100)
    const byManor = await plotCard(63500, 1200, [m1, m2, o1])
    const hiddenCard = await plotCard(63600, 1300, [m1, m2, o1], { dm_only: true })
    // The DM moves every zone, the DM-only cellar too, each by a different amount.
    await shift(dmA, [
      [k, 100, 0],
      [l, 0, 100],
      [manor, 200, 0],
      [cellar, 0, 300],
      [o, 0, 200],
    ])
    const after = await dmView()
    // Without the hidden person, K and L tie and the smaller K wins (L would win with it).
    expect(point(after.plots.get(byPeople))).toEqual({ x: 60700, y: 600 })
    // Without the cellar, its people stand in the manor: two against O's one.
    expect(point(after.plots.get(byManor))).toEqual({ x: 63700, y: 1200 })
    // A DM-only card counts the cellar: it goes with it.
    expect(point(after.plots.get(hiddenCard))).toEqual({ x: 63600, y: 1600 })
    // The cellar's people themselves follow the cellar in the DM's arrangement, as before.
    expect(point(after.people.get(m1))).toEqual({ x: 62150, y: 450 })
  })
})

// A PRE copied before 20270125120000 receives the remapped carry rules.
describe('chronicle carry rules in PRE', () => {
  const pre = new PGlite()
  const migration = '20270125120000_chronicle_arrange_carry.sql'
  beforeAll(async () => {
    await pre.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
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
      await pre.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
    await pre.exec(
      withExposureSql(
        etlCommand(['--apply']).query,
        readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
      ),
    )
    for (const file of files.filter((f) => f >= migration))
      await pre.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  }, 180000)
  afterAll(() => pre.close())

  it('points the PRE functions at PRE and keeps the helpers closed', async () => {
    const definition = async (fn: string) =>
      (
        await pre.query<{ result: string }>(
          `select pg_get_functiondef('${fn}'::regprocedure) result`,
        )
      ).rows[0]!.result
    const arrangeDef = await definition('pre.arrange_chronicle_map(uuid,jsonb)')
    expect(arrangeDef).toContain('pre_private.chronicle_plot_carry_delta(target_campaign')
    const plotDef = await definition(
      'pre_private.chronicle_plot_carry_delta(uuid,uuid,double precision,double precision,jsonb,boolean)',
    )
    const zoneDef = await definition(
      'pre_private.chronicle_zone_at(uuid,double precision,double precision,boolean)',
    )
    expect(zoneDef).toContain(
      'order by z.width::double precision * z.height::double precision, z.id',
    )
    for (const def of [arrangeDef, plotDef, zoneDef]) {
      expect(def).not.toMatch(/\bpublic\.|\bprivate\./)
      expect(def).toContain("search_path TO ''")
    }
    const grants = (
      await pre.query<{ fn: string; anon: boolean; authenticated: boolean }>(
        `select p.oid::regprocedure::text fn,
           has_function_privilege('anon', p.oid, 'execute') anon,
           has_function_privilege('authenticated', p.oid, 'execute') authenticated
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where (n.nspname, p.proname) in (('pre', 'arrange_chronicle_map'),
            ('pre_private', 'chronicle_zone_at'), ('pre_private', 'chronicle_zone_delta'),
            ('pre_private', 'chronicle_carry_delta'), ('pre_private', 'chronicle_plot_carry_delta'))
          order by 1`,
      )
    ).rows
    expect(grants).toHaveLength(5)
    for (const row of grants)
      expect(row, row.fn).toMatchObject({
        anon: false,
        authenticated: row.fn.startsWith('pre.arrange_chronicle_map'),
      })
  })
})
