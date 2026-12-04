import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-214 / RYT-215: Crónicas Hilos. Threads, kinds, sticky notes, zones, plot threads and positions
// on the map; hidden ones never reach a Player, every write carries a revision, and history and
// restore cover the map elements.
const db = new PGlite()
type Json = Record<string, unknown>
type Element = Json & { id: string; revision: number }
type MapData = {
  dm: boolean
  revision: number
  kinds: (Element & { name: string })[]
  threads: (Element & { picture: Json | null; kind_id: string })[]
  stickies: (Element & { thread_id: string | null; body: string })[]
  zones: Element[]
  plots: (Element & { people: string[] })[]
  positions: (Json & { person_id: string; revision: number; x: number; y: number })[]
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

const map = (c = campaignA, locale = 'es') =>
  scalar<MapData>('select public.get_chronicle_map($1, $2) result', [c, locale])
const person = (id: string, payload: Json = {}, c = campaignA) =>
  scalar<Element>('select public.save_chronicle_person($1, $2, null, $3) result', [
    c,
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
  ])
const rpc =
  (name: string) =>
  (id: string, revision: number | null, payload: Json, c = campaignA) =>
    scalar<Element & Json>(`select public.${name}($1, $2, $3, $4) result`, [
      c,
      id,
      revision,
      JSON.stringify(payload),
    ])
const saveKind = rpc('save_chronicle_kind')
const saveThread = rpc('save_chronicle_thread')
const saveSticky = rpc('save_chronicle_sticky')
const saveZone = rpc('save_chronicle_zone')
const savePlot = rpc('save_chronicle_plot')
const kindPayload = (name: string, extra: Json = {}) => ({
  name,
  colour: '#8fb6f0',
  stroke: 'solid',
  width: 2,
  arrow: 'end',
  icon: null,
  position: 10,
  ...extra,
})
const threadPayload = (from: string, to: string, kind: string, extra: Json = {}) => ({
  from_person: from,
  to_person: to,
  kind_id: kind,
  motive: '',
  certainty: 'confirmed',
  from_episode: 1,
  until_episode: null,
  picture_id: null,
  dm_only: false,
  ...extra,
})
const stickyPayload = (extra: Json = {}) => ({
  person_id: null,
  thread_id: null,
  x: 10,
  y: 20,
  colour: 'yellow',
  body: 'A note',
  picture_id: null,
  folded: false,
  dm_only: false,
  ...extra,
})
const plotPayload = (extra: Json = {}) => ({
  body: 'Who stole the crown?',
  people: [],
  from_episode: 2,
  closed_episode: null,
  x: 0,
  y: 0,
  dm_only: false,
  ...extra,
})
const move = (items: Json[], c = campaignA) =>
  scalar<Json[]>('select public.move_chronicle_people($1, $2) result', [c, JSON.stringify(items)])
const history = (kind: string, id: string, c = campaignA) =>
  scalar<(Json & { id: number; action: string; snapshot: Json })[]>(
    'select public.list_chronicle_history($1, $2, $3) result',
    [c, kind, id],
  )
const restore = (revision: number, c = campaignA) =>
  scalar<Element & Json>('select public.restore_chronicle_revision($1, $2) result', [c, revision])

async function insertPicture(dmOnly: boolean, c = campaignA) {
  const id = randomUUID()
  await asSystem()
  await db.query(
    `insert into public.chronicle_pictures (id, campaign_id, width, height, bytes, full_path, thumb_path, dm_only)
     values ($1, $2, 10, 10, 100, $3, $4, $5)`,
    [id, c, `public/${c}/${id}/full.webp`, `public/${c}/${id}/thumb.webp`, dmOnly],
  )
  return id
}

const andy = randomUUID()
const bea = randomUUID()
const cato = randomUUID()
const spy = randomUUID()
let family: string, enmity: string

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
  campaignA = await campaign(dmA, 'Eryndor')
  campaignB = await campaign(dmB, 'Winter Keep')
  await join(campaignA, dmA, playerA)
  await setModules(campaignA, dmA, ['chronicles'])
  await asUser(dmA)
  await person(andy, { name: 'Andy' })
  await person(bea, { name: 'Bea' })
  await person(cato, { name: 'Cato' })
  await person(spy, { name: 'The spy', dm_only: true })
}, 180000)
afterAll(() => db.close())

describe('chronicles threads (RYT-214)', () => {
  it('keeps the map tables closed to clients and anon out of every function', async () => {
    await asUser(dmA)
    for (const table of [
      'public.chronicle_thread_kinds',
      'public.chronicle_threads',
      'public.chronicle_stickies',
      'public.chronicle_zones',
      'public.chronicle_plots',
      'public.chronicle_positions',
      'private.chronicle_map_state',
    ])
      await refused(`select * from ${table}`)
    await refused('select private.chronicle_thread_secret($1)', [randomUUID()])
    await refused("select private.chronicle_seed_kinds($1, 'es')", [campaignA])
    await refused("select private.chronicle_snapshot_view('plot', '{}', false)")
    await asAnon()
    const id = randomUUID()
    await refused("select public.get_chronicle_map($1, 'es')", [campaignA])
    for (const name of [
      'save_chronicle_kind',
      'save_chronicle_thread',
      'save_chronicle_sticky',
      'save_chronicle_zone',
      'save_chronicle_plot',
    ])
      await refused(`select public.${name}($1, $2, null, '{}')`, [campaignA, id])
    for (const name of [
      'delete_chronicle_thread',
      'delete_chronicle_sticky',
      'delete_chronicle_zone',
      'delete_chronicle_plot',
    ])
      await refused(`select public.${name}($1, $2, 1)`, [campaignA, id])
    await refused('select public.delete_chronicle_kind($1, $2, 1, null)', [campaignA, id])
    await refused("select public.move_chronicle_people($1, '[]')", [campaignA])
  })

  it('creates the suggested kinds once, in the first reader’s language', async () => {
    await asUser(playerA)
    const first = await map()
    expect(first.dm).toBe(false)
    expect(first.kinds.map((k) => k.name)).toEqual([
      'Familia',
      'Amor',
      'Alianza',
      'Enemistad',
      'Pacto o deuda',
      'Trama',
      'Opinión',
    ])
    await asUser(dmA)
    const again = await map(campaignA, 'en')
    expect(again.dm).toBe(true)
    expect(again.kinds.map((k) => k.id)).toEqual(first.kinds.map((k) => k.id))
    family = first.kinds[0]!.id
    enmity = first.kinds[3]!.id
    await asUser(dmB)
    expect((await map(campaignB, 'en')).kinds.map((k) => k.name)).toContain('Pact or debt')
  })

  it('refuses outsiders and the DM of another campaign everywhere', async () => {
    await asUser(dmA)
    const thread = await saveThread(randomUUID(), null, threadPayload(andy, bea, family))
    for (const who of [outsider, dmB]) {
      await asUser(who)
      await refused("select public.get_chronicle_map($1, 'es')", [campaignA])
      await refused('select public.save_chronicle_thread($1, $2, null, $3)', [
        campaignA,
        randomUUID(),
        JSON.stringify(threadPayload(andy, bea, family)),
      ])
      await refused('select public.save_chronicle_kind($1, $2, null, $3)', [
        campaignA,
        randomUUID(),
        JSON.stringify(kindPayload('Rivals')),
      ])
      await refused('select public.save_chronicle_sticky($1, $2, null, $3)', [
        campaignA,
        randomUUID(),
        JSON.stringify(stickyPayload()),
      ])
      await refused('select public.save_chronicle_zone($1, $2, null, $3)', [
        campaignA,
        randomUUID(),
        JSON.stringify({ name: 'Port', colour: '#336699', x: 0, y: 0, width: 300, height: 200 }),
      ])
      await refused('select public.save_chronicle_plot($1, $2, null, $3)', [
        campaignA,
        randomUUID(),
        JSON.stringify(plotPayload()),
      ])
      await refused('select public.delete_chronicle_thread($1, $2, $3)', [
        campaignA,
        thread.id,
        thread.revision,
      ])
      await refused('select public.delete_chronicle_kind($1, $2, 1, null)', [campaignA, family])
      await refused('select public.move_chronicle_people($1, $2)', [
        campaignA,
        JSON.stringify([{ person_id: andy, x: 1, y: 1, revision: null }]),
      ])
      await refused("select public.list_chronicle_history($1, 'thread', $2)", [
        campaignA,
        thread.id,
      ])
      await refused('select public.restore_chronicle_revision($1, 1)', [campaignA])
      // Their own campaign cannot reach campaign A's elements either.
      if (who === dmB)
        await expect(
          saveThread(thread.id, thread.revision, threadPayload(andy, bea, family), campaignB),
        ).rejects.toThrow(/Invalid request|Unavailable/)
    }
    await asUser(dmA)
    await scalar('select public.delete_chronicle_thread($1, $2, $3) result', [
      campaignA,
      thread.id,
      thread.revision,
    ])
  })

  it('lets a Player create and edit a thread with revision checks and an idempotent create', async () => {
    await asUser(playerA)
    const id = randomUUID()
    const payload = threadPayload(andy, bea, family, { motive: 'Brothers', from_episode: 2 })
    const created = await saveThread(id, null, payload)
    expect(created).toMatchObject({ motive: 'Brothers', revision: 1, from_episode: 2 })
    // A retried create with the same fields replays; a different one is stale.
    expect((await saveThread(id, null, payload)).revision).toBe(1)
    await expect(saveThread(id, null, { ...payload, motive: 'x' })).rejects.toThrow(
      /Stale revision/,
    )
    const edited = await saveThread(id, 1, { ...payload, kind_id: enmity, certainty: 'rumour' })
    expect(edited).toMatchObject({ revision: 2, kind_id: enmity, certainty: 'rumour' })
    await expect(saveThread(id, 1, payload)).rejects.toThrow(/Stale revision/)

    for (const bad of [
      threadPayload(andy, andy, family),
      threadPayload(andy, bea, family, { from_episode: 4, until_episode: 4 }),
      threadPayload(andy, bea, family, { certainty: 'maybe' }),
      threadPayload(andy, bea, family, { motive: 'x'.repeat(141) }),
      { ...threadPayload(andy, bea, family), dm_only: 'no' },
    ])
      await expect(saveThread(randomUUID(), null, bad)).rejects.toThrow(/Invalid request/)
    await expect(
      saveThread(randomUUID(), null, threadPayload(andy, bea, randomUUID())),
    ).rejects.toThrow(/Unavailable/)
    expect((await map()).threads.map((t) => t.id)).toContain(id)
  })

  it('never lets hidden threads, notes, plot threads or people reach a Player', async () => {
    await asUser(dmA)
    const toSpy = await saveThread(randomUUID(), null, threadPayload(andy, spy, enmity))
    const secret = await saveThread(
      randomUUID(),
      null,
      threadPayload(bea, cato, family, { dm_only: true, motive: 'Secret twins' }),
    )
    const secretNote = await saveSticky(
      randomUUID(),
      null,
      stickyPayload({ body: 'Only the DM knows', dm_only: true }),
    )
    const noteOnSecret = await saveSticky(
      randomUUID(),
      null,
      stickyPayload({ body: 'On the twins', thread_id: secret.id }),
    )
    const noteOnSpy = await saveSticky(
      randomUUID(),
      null,
      stickyPayload({ body: 'Watch him', person_id: spy }),
    )
    const secretPlot = await savePlot(
      randomUUID(),
      null,
      plotPayload({ body: 'The spy’s plan', dm_only: true }),
    )
    const sharedPlot = await savePlot(
      randomUUID(),
      null,
      plotPayload({ body: 'The crown', people: [andy, spy] }),
    )
    await move([{ person_id: spy, x: 500, y: 500, revision: null }])

    const dmView = await map()
    expect(dmView.threads.map((t) => t.id)).toEqual(expect.arrayContaining([toSpy.id, secret.id]))
    expect(dmView.positions.map((p) => p.person_id)).toContain(spy)

    await asUser(playerA)
    const view = await map()
    const text = JSON.stringify(view)
    for (const hidden of [
      toSpy.id,
      secret.id,
      secretNote.id,
      noteOnSecret.id,
      noteOnSpy.id,
      secretPlot.id,
      spy,
      'Secret twins',
      'Only the DM knows',
      'The spy’s plan',
    ])
      expect(text).not.toContain(hidden)
    expect(view.plots.find((p) => p.id === sharedPlot.id)?.people).toEqual([andy])

    // A Player cannot hide, reach hidden people, or touch hidden elements.
    await expect(
      saveThread(randomUUID(), null, threadPayload(andy, bea, family, { dm_only: true })),
    ).rejects.toThrow(/Forbidden/)
    await expect(saveThread(randomUUID(), null, threadPayload(andy, spy, family))).rejects.toThrow(
      /Unavailable/,
    )
    await expect(saveThread(secret.id, 1, threadPayload(bea, cato, family))).rejects.toThrow(
      /Unavailable/,
    )
    await refused(
      'select public.delete_chronicle_thread($1, $2, 1)',
      [campaignA, toSpy.id],
      /Unavailable/,
    )
    await expect(saveSticky(randomUUID(), null, stickyPayload({ person_id: spy }))).rejects.toThrow(
      /Unavailable/,
    )
    await expect(
      saveSticky(randomUUID(), null, stickyPayload({ thread_id: secret.id })),
    ).rejects.toThrow(/Unavailable/)
    await expect(saveSticky(secretNote.id, 1, stickyPayload())).rejects.toThrow(/Unavailable/)
    await expect(savePlot(secretPlot.id, 1, plotPayload())).rejects.toThrow(/Unavailable/)
    await expect(savePlot(randomUUID(), null, plotPayload({ people: [spy] }))).rejects.toThrow(
      /Unavailable/,
    )
    await expect(move([{ person_id: spy, x: 1, y: 1, revision: 1 }])).rejects.toThrow(/Unavailable/)
    await refused(
      "select public.list_chronicle_history($1, 'thread', $2)",
      [campaignA, secret.id],
      /Unavailable/,
    )
    await refused(
      "select public.list_chronicle_history($1, 'thread', $2)",
      [campaignA, toSpy.id],
      /Unavailable/,
    )

    // A Player's edit of a shared plot thread keeps the hidden person the DM put there.
    const edited = await savePlot(
      sharedPlot.id,
      1,
      plotPayload({ body: 'The lost crown', people: [andy, bea] }),
    )
    expect(edited.people).toEqual([andy, bea].sort())
    const plotHistory = await history('plot', sharedPlot.id)
    expect(JSON.stringify(plotHistory)).not.toContain(spy)
    await asUser(dmA)
    expect((await map()).plots.find((p) => p.id === sharedPlot.id)?.people).toEqual(
      expect.arrayContaining([andy, bea, spy]),
    )
  })

  it('hides a DM-only picture on a shared thread and keeps it through a Player’s edit', async () => {
    const pictureId = randomUUID()
    await asSystem()
    await db.query(
      `insert into public.chronicle_pictures (id, campaign_id, width, height, bytes, full_path, thumb_path, dm_only)
       values ($1, $2, 10, 10, 100, $3, $4, true)`,
      [
        pictureId,
        campaignA,
        `public/${campaignA}/${pictureId}/full.webp`,
        `public/${campaignA}/${pictureId}/thumb.webp`,
      ],
    )
    await asUser(dmA)
    const thread = await saveThread(
      randomUUID(),
      null,
      threadPayload(cato, andy, family, { picture_id: pictureId }),
    )
    expect(thread.picture).toMatchObject({ id: pictureId })
    await asUser(playerA)
    const seen = (await map()).threads.find((t) => t.id === thread.id)
    expect(seen?.picture).toBeNull()
    expect(JSON.stringify(await history('thread', thread.id))).not.toContain(pictureId)
    await expect(
      saveThread(randomUUID(), null, threadPayload(cato, bea, family, { picture_id: pictureId })),
    ).rejects.toThrow(/Unavailable/)
    // Choosing another picture does not replace the one the DM hid.
    const visible = await insertPicture(false)
    await asUser(playerA)
    await saveThread(
      thread.id,
      1,
      threadPayload(cato, andy, family, { motive: 'Old debt', picture_id: visible }),
    )
    await asUser(dmA)
    const kept = (await map()).threads.find((t) => t.id === thread.id)
    expect(kept).toMatchObject({ motive: 'Old debt', picture: { id: pictureId } })
  })

  it('edits kinds, refuses taken names and moves threads before deleting a kind in use', async () => {
    await asUser(playerA)
    const rivals = randomUUID()
    await saveKind(rivals, null, kindPayload('Rivals', { icon: 'swords' }))
    await expect(saveKind(randomUUID(), null, kindPayload('rivals'))).rejects.toThrow(/Name taken/)
    await expect(
      saveKind(randomUUID(), null, kindPayload('Bad', { colour: 'red' })),
    ).rejects.toThrow(/Invalid request/)
    await expect(
      saveKind(randomUUID(), null, kindPayload('Bad', { icon: 'rocket' })),
    ).rejects.toThrow(/Invalid request/)
    const restyled = await saveKind(
      rivals,
      1,
      kindPayload('Rivals', { colour: '#f0705a', stroke: 'dashed' }),
    )
    expect(restyled).toMatchObject({ revision: 2, stroke: 'dashed' })

    const thread = await saveThread(randomUUID(), null, threadPayload(bea, cato, rivals))
    await refused(
      'select public.delete_chronicle_kind($1, $2, 2, null)',
      [campaignA, rivals],
      /Kind in use/,
    )
    await refused(
      'select public.delete_chronicle_kind($1, $2, 2, $2)',
      [campaignA, rivals],
      /Invalid request/,
    )
    await refused(
      'select public.delete_chronicle_kind($1, $2, 1, $3)',
      [campaignA, rivals, family],
      /Stale revision/,
    )
    await scalar('select public.delete_chronicle_kind($1, $2, 2, $3) result', [
      campaignA,
      rivals,
      family,
    ])
    const after = await map()
    expect(after.kinds.map((k) => k.id)).not.toContain(rivals)
    expect(after.threads.find((t) => t.id === thread.id)).toMatchObject({
      kind_id: family,
      revision: 2,
    })
  })

  it('caps the kinds of a campaign', async () => {
    await asUser(dmA)
    const count = (await map()).kinds.length
    for (let i = count; i < 40; i++) await saveKind(randomUUID(), null, kindPayload(`Kind ${i}`))
    await expect(saveKind(randomUUID(), null, kindPayload('One too many'))).rejects.toThrow(
      /Quota exceeded/,
    )
  })

  it('moves people in one batch, refuses a stale batch whole and keeps others’ moves', async () => {
    await asUser(playerA)
    const placed = await move([
      { person_id: andy, x: 100, y: 50, revision: null },
      { person_id: bea, x: -200.25, y: 80, revision: null },
    ])
    expect(placed).toHaveLength(2)
    // The DM moves Cato at the same time: both changes stay.
    await asUser(dmA)
    await move([{ person_id: cato, x: 0, y: 300, revision: null }])
    await asUser(playerA)
    let view = await map()
    const at = (id: string) => view.positions.find((p) => p.person_id === id)
    expect(at(andy)).toMatchObject({ x: 100, y: 50, revision: 1 })
    expect(at(bea)?.x).toBeCloseTo(-200.3, 1)
    expect(at(cato)).toMatchObject({ x: 0, y: 300 })

    // One stale item refuses the whole batch.
    await expect(
      move([
        { person_id: andy, x: 1, y: 1, revision: 1 },
        { person_id: bea, x: 1, y: 1, revision: 7 },
      ]),
    ).rejects.toThrow(/Stale revision/)
    view = await map()
    expect(at(andy)).toMatchObject({ x: 100, revision: 1 })

    for (const bad of [
      [],
      [{ person_id: andy, x: 1e7, y: 0, revision: 1 }],
      [{ person_id: andy, x: '1', y: 0, revision: 1 }],
      [
        { person_id: andy, x: 1, y: 0, revision: 1 },
        { person_id: andy, x: 2, y: 0, revision: 1 },
      ],
    ])
      await expect(move(bad)).rejects.toThrow(/Invalid request/)

    // x and y null send a person back to the row.
    await move([{ person_id: bea, x: null, y: null, revision: 1 }])
    view = await map()
    expect(at(bea)).toBeUndefined()
  })

  it('signals Player-visible changes only', async () => {
    await asUser(dmA)
    const before = (await map()).revision
    await move([{ person_id: spy, x: 520, y: 500, revision: 1 }])
    expect((await map()).revision).toBe(before)
    await saveSticky(randomUUID(), null, stickyPayload({ body: 'Hidden', dm_only: true }))
    expect((await map()).revision).toBe(before)
    await move([{ person_id: andy, x: 110, y: 50, revision: 1 }])
    expect((await map()).revision).toBeGreaterThan(before)
  })

  it('turns a deleted thread’s notes loose and restores the thread from its history', async () => {
    await asUser(playerA)
    const id = randomUUID()
    await saveThread(id, null, threadPayload(andy, cato, family, { motive: 'Mentor' }))
    await saveThread(id, 1, threadPayload(andy, cato, family, { motive: 'Former mentor' }))
    const note = await saveSticky(randomUUID(), null, stickyPayload({ thread_id: id }))
    await scalar('select public.delete_chronicle_thread($1, $2, 2) result', [campaignA, id])
    // A second delete is a no-op.
    await scalar('select public.delete_chronicle_thread($1, $2, 2) result', [campaignA, id])
    let view = await map()
    expect(view.threads.map((t) => t.id)).not.toContain(id)
    expect(view.stickies.find((s) => s.id === note.id)?.thread_id).toBeNull()

    const log = await history('thread', id)
    expect(log.map((r) => r.action)).toEqual(['delete', 'update', 'create'])
    const restored = await restore(log.find((r) => r.action === 'create')!.id)
    expect(restored).toMatchObject({ id, motive: 'Mentor', revision: 1 })
    expect((await history('thread', id))[0]!.action).toBe('restore')
    view = await map()
    expect(view.threads.map((t) => t.id)).toContain(id)
  })

  it('lets a Player keep zones and notes, and restore a note', async () => {
    await asUser(playerA)
    const zone = randomUUID()
    const created = await saveZone(zone, null, {
      name: 'The port',
      colour: '#336699',
      x: -50,
      y: 10,
      width: 400,
      height: 300,
    })
    expect(created).toMatchObject({ name: 'The port', revision: 1 })
    await expect(
      saveZone(randomUUID(), null, {
        name: 'Tiny',
        colour: '#336699',
        x: 0,
        y: 0,
        width: 10,
        height: 10,
      }),
    ).rejects.toThrow(/Invalid request/)
    await scalar('select public.delete_chronicle_zone($1, $2, 1) result', [campaignA, zone])
    expect((await map()).zones.map((z) => z.id)).not.toContain(zone)
    const zoneLog = await history('zone', zone)
    await restore(zoneLog.find((r) => r.action === 'create')!.id)
    expect((await map()).zones.map((z) => z.id)).toContain(zone)

    const note = randomUUID()
    await saveSticky(note, null, stickyPayload({ body: 'First', person_id: andy }))
    await saveSticky(note, 1, stickyPayload({ body: 'Second', person_id: andy, folded: true }))
    await expect(saveSticky(note, 1, stickyPayload())).rejects.toThrow(/Stale revision/)
    await expect(
      saveSticky(randomUUID(), null, stickyPayload({ person_id: andy, thread_id: randomUUID() })),
    ).rejects.toThrow(/Invalid request/)
    await expect(saveSticky(randomUUID(), null, stickyPayload({ body: '' }))).rejects.toThrow(
      /Invalid request/,
    )
    const log = await history('sticky', note)
    await restore(log.find((r) => r.action === 'create')!.id)
    expect((await map()).stickies.find((s) => s.id === note)).toMatchObject({
      body: 'First',
      folded: false,
      revision: 3,
    })
  })

  it('clears a deleted account from map authors', async () => {
    await asSystem()
    const def = await scalar<string>(
      "select pg_get_functiondef('public.delete_my_account(text,uuid)'::regprocedure) result",
    )
    for (const table of ['thread_kinds', 'threads', 'stickies', 'zones', 'plots', 'positions'])
      expect(def).toContain(`public.chronicle_${table} set updated_by = null`)
  })

  it('closes the map to Players when the DM switches the module off', async () => {
    await setModules(campaignA, dmA, [])
    await asUser(playerA)
    await refused("select public.get_chronicle_map($1, 'es')", [campaignA])
    await refused('select public.move_chronicle_people($1, $2)', [
      campaignA,
      JSON.stringify([{ person_id: andy, x: 1, y: 1, revision: 2 }]),
    ])
    await asUser(dmA)
    expect((await map()).dm).toBe(true)
    await setModules(campaignA, dmA, ['chronicles'])
  })
  it('keeps the notes of a deleted hidden thread hidden', async () => {
    await asUser(dmA)
    const secret = await saveThread(
      randomUUID(),
      null,
      threadPayload(andy, cato, family, { dm_only: true }),
    )
    const note = await saveSticky(
      randomUUID(),
      null,
      stickyPayload({ body: 'Twins, really', thread_id: secret.id }),
    )
    await scalar('select public.delete_chronicle_thread($1, $2, 1) result', [campaignA, secret.id])
    expect((await map()).stickies.find((s) => s.id === note.id)).toMatchObject({
      thread_id: null,
      dm_only: true,
    })
    await asUser(playerA)
    expect(JSON.stringify(await map())).not.toContain('Twins, really')
    await refused(
      "select public.list_chronicle_history($1, 'sticky', $2)",
      [campaignA, note.id],
      /Unavailable/,
    )
  })

  it('hides the map history that names a person once the DM hides them', async () => {
    const dee = randomUUID()
    const eli = randomUUID()
    await asUser(dmA)
    await person(dee, { name: 'Dee' })
    await person(eli, { name: 'Eli' })
    await asUser(playerA)
    const id = randomUUID()
    await saveThread(id, null, threadPayload(andy, dee, family, { motive: 'Owes Dee' }))
    await saveThread(id, 1, threadPayload(andy, eli, family, { motive: 'Owes Eli' }))
    const note = await saveSticky(
      randomUUID(),
      null,
      stickyPayload({ person_id: dee, body: 'Dee lies' }),
    )
    await saveSticky(note.id, 1, stickyPayload({ body: 'Loose now' }))
    await asUser(dmA)
    await scalar('select public.save_chronicle_person($1, $2, 1, $3) result', [
      campaignA,
      dee,
      JSON.stringify({
        name: 'Dee',
        aliases: [],
        role: '',
        faction: '',
        place: '',
        played_by: '',
        shape: 'circle',
        size: 2,
        first_episode: null,
        dm_only: true,
      }),
    ])
    await asUser(playerA)
    const threadLog = JSON.stringify(await history('thread', id))
    expect(threadLog).toContain('Owes Eli')
    expect(threadLog).not.toContain(dee)
    expect(threadLog).not.toContain('Owes Dee')
    const noteLog = JSON.stringify(await history('sticky', note.id))
    expect(noteLog).toContain('Loose now')
    expect(noteLog).not.toContain(dee)
  })

  it('lets a Player delete a kind only hidden threads use, without learning about them', async () => {
    await asUser(dmA)
    // The campaign is at its 40 kinds: one of the extra ones nobody uses yet.
    const quiet = (await map()).kinds.find((k) => k.name === 'Kind 39')!.id
    const hidden = await saveThread(
      randomUUID(),
      null,
      threadPayload(bea, cato, quiet, { dm_only: true }),
    )
    await asUser(playerA)
    expect(
      await scalar('select public.delete_chronicle_kind($1, $2, 1, null) result', [
        campaignA,
        quiet,
      ]),
    ).toMatchObject({ deleted: true })
    await asUser(dmA)
    const view = await map()
    expect(view.kinds.map((k) => k.id)).not.toContain(quiet)
    expect(view.threads.find((t) => t.id === hidden.id)?.kind_id).toBe(family)
  })

  it('logs the suggested kinds and removes a deleted campaign’s map with it', async () => {
    await setModules(campaignB, dmB, ['chronicles'])
    await asUser(dmB)
    const kinds = (await map(campaignB, 'en')).kinds
    expect((await history('kind', kinds[0]!.id, campaignB)).map((r) => r.action)).toEqual([
      'create',
    ])
    const a = randomUUID()
    const b = randomUUID()
    await person(a, { name: 'Ava' }, campaignB)
    await person(b, { name: 'Bo' }, campaignB)
    const thread = await saveThread(
      randomUUID(),
      null,
      threadPayload(a, b, kinds[0]!.id),
      campaignB,
    )
    await saveSticky(randomUUID(), null, stickyPayload({ thread_id: thread.id }), campaignB)
    await saveSticky(randomUUID(), null, stickyPayload(), campaignB)
    await asSystem()
    await db.query('delete from public.campaigns where id = $1', [campaignB])
    for (const table of ['chronicle_stickies', 'chronicle_threads', 'chronicle_thread_kinds'])
      expect(
        await scalar<number>(
          `select count(*)::int result from public.${table} where campaign_id = $1`,
          [campaignB],
        ),
      ).toBe(0)
  })
})
