import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-213: the Crónicas cast. The whole table writes people, facts by episode and episodes, with
// a revision log and restore; DM-only people, facts and notes never reach a Player.
const db = new PGlite()
type Json = Record<string, unknown>
type Person = Json & { id: string; revision: number; facts: Json[]; note?: string | null }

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
async function refused(sql: string, args: unknown[] = [], pattern = /Forbidden|permission denied/) {
  await expect(db.query(sql, args)).rejects.toThrow(pattern)
}
async function setModules(c: string, dm: string, modules: string[]) {
  await asUser(dm)
  await db.query('select public.set_campaign_modules($1, $2)', [c, modules])
}

let dmA: string, playerA: string, dmB: string, outsider: string
let campaignA: string, campaignB: string

const person = (name: string, extra: Json = {}) => ({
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
const savePerson = (id: string, revision: number | null, payload: Json, c = campaignA) =>
  scalar<Person>('select public.save_chronicle_person($1, $2, $3, $4) result', [
    c,
    id,
    revision,
    JSON.stringify(payload),
  ])
const saveFact = (id: string, revision: number | null, payload: Json, c = campaignA) =>
  scalar<Json & { revision: number }>('select public.save_chronicle_fact($1, $2, $3, $4) result', [
    c,
    id,
    revision,
    JSON.stringify({ certainty: 'confirmed', dm_only: false, body: '', ...payload }),
  ])
const get = (c = campaignA) =>
  scalar<{ dm: boolean; revision: number; people: Person[]; episodes: Json[] }>(
    'select public.get_chronicles($1) result',
    [c],
  )
const history = (kind: string, id: string) =>
  scalar<(Json & { id: number; action: string; author: Json | null })[]>(
    'select public.list_chronicle_history($1, $2, $3) result',
    [campaignA, kind, id],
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

  dmA = await user('dma')
  playerA = await user('playera')
  dmB = await user('dmb')
  outsider = await user('outsider')
  campaignA = await campaign(dmA, 'Eryndor')
  campaignB = await campaign(dmB, 'Winter Keep')
  await join(campaignA, dmA, playerA)
  await asSystem()
  await db.query("insert into public.profiles (user_id, username) values ($1, 'pina')", [playerA])
}, 180000)
afterAll(() => db.close())

describe('chronicles cast (RYT-213)', () => {
  const celia = randomUUID()
  const robber = randomUUID()
  const secret = randomUUID()
  const alive = randomUUID()
  const egg = randomUUID()
  const hidden = randomUUID()
  const episode = randomUUID()

  it('keeps every chronicle table closed to clients and anon out of every function', async () => {
    await asUser(dmA)
    for (const table of ['chronicle_episodes', 'chronicle_people', 'chronicle_facts'])
      await refused(`select * from public.${table}`)
    await refused('select * from private.chronicle_notes')
    await refused('select * from private.chronicle_revisions')
    await asAnon()
    await refused('select public.get_chronicles($1)', [campaignA])
    await refused('select public.save_chronicle_person($1, $2, null, $3)', [
      campaignA,
      randomUUID(),
      JSON.stringify(person('X')),
    ])
    await refused('select * from public.chronicle_signals')
  })

  it('opens to Players only while the DM has the chronicles module on', async () => {
    await asUser(playerA)
    await refused('select public.get_chronicles($1)', [campaignA])
    await asUser(dmA)
    expect((await get()).dm).toBe(true)
    await setModules(campaignA, dmA, ['party', 'chronicles'])
    await asUser(playerA)
    expect((await get()).dm).toBe(false)
  })

  it('lets a Player create and edit people, facts and episodes, recording author and time', async () => {
    await asUser(playerA)
    const created = await savePerson(celia, null, person('Celia', { aliases: ['La bruja'] }))
    expect(created).toMatchObject({ name: 'Celia', aliases: ['La bruja'], revision: 1 })
    expect(created.updated_by).toMatchObject({ id: playerA, name: 'pina' })
    // A retried create with the same content is a replay; different content is a conflict.
    expect(
      (await savePerson(celia, null, person('Celia', { aliases: ['La bruja'] }))).revision,
    ).toBe(1)
    await refused(
      'select public.save_chronicle_person($1, $2, null, $3)',
      [campaignA, celia, JSON.stringify(person('Celia 2'))],
      /Stale revision/,
    )
    const edited = await savePerson(
      celia,
      1,
      person('Celia', { role: 'Bruja', shape: 'diamond', size: 3 }),
    )
    expect(edited).toMatchObject({ role: 'Bruja', shape: 'diamond', size: 3, revision: 2 })
    await refused(
      'select public.save_chronicle_person($1, $2, 1, $3)',
      [campaignA, celia, JSON.stringify(person('Celia'))],
      /Stale revision/,
    )

    const status = await saveFact(alive, null, {
      person_id: celia,
      kind: 'status',
      status: 'other',
      body: 'En un huevo de cristal',
      from_episode: 4,
      until_episode: 7,
    })
    expect(status).toMatchObject({ from_episode: 4, until_episode: 7, revision: 1 })
    await saveFact(randomUUID(), null, {
      person_id: celia,
      kind: 'milestone',
      body: 'Clavó su daga al Leviatán',
      certainty: 'suspected',
      from_episode: 8,
    })
    const ep = await scalar<Json>('select public.save_chronicle_episode($1, $2, null, $3) result', [
      campaignA,
      episode,
      JSON.stringify({ number: 9, title: 'El mar me dejó elegir', played_on: '2026-11-28' }),
    ])
    expect(ep).toMatchObject({ number: 9, played_on: '2026-11-28' })
    await refused(
      'select public.save_chronicle_episode($1, $2, null, $3)',
      [campaignA, randomUUID(), JSON.stringify({ number: 9, title: '' })],
      /Episode taken/,
    )

    const log = await history('person', celia)
    expect(log.map((entry) => entry.action)).toEqual(['update', 'create'])
    expect(log[0]!.author).toMatchObject({ id: playerA, name: 'pina' })
  })

  it('refuses invalid facts', async () => {
    await asUser(playerA)
    for (const bad of [
      { person_id: celia, kind: 'status', status: 'alive', from_episode: 5, until_episode: 5 },
      { person_id: celia, kind: 'status', status: 'other', body: '', from_episode: 1 },
      { person_id: celia, kind: 'milestone', body: '', from_episode: 1 },
      { person_id: celia, kind: 'status', status: 'sleepy', from_episode: 1 },
      { person_id: celia, kind: 'status', status: 'alive', from_episode: 0 },
      { person_id: 'nope', kind: 'status', status: 'alive', from_episode: 1 },
    ])
      await refused(
        'select public.save_chronicle_fact($1, $2, null, $3)',
        [
          campaignA,
          randomUUID(),
          JSON.stringify({ certainty: 'confirmed', dm_only: false, body: '', ...bad }),
        ],
        /Invalid request/,
      )
  })

  it('keeps DM-only people, facts and notes away from Players, and their changes off the signal', async () => {
    await asUser(dmA)
    const before = (await get()).revision
    await savePerson(secret, null, person('R0B3R vivo', { dm_only: true }))
    await saveFact(hidden, null, {
      person_id: celia,
      kind: 'milestone',
      body: 'Es Isolde',
      from_episode: 1,
      dm_only: true,
    })
    const noted = await scalar<Person>('select public.save_chronicle_note($1, $2, $3) result', [
      campaignA,
      celia,
      'Sabe dónde está R0B3R',
    ])
    expect(noted.note).toBe('Sabe dónde está R0B3R')
    expect((await get()).revision).toBe(before)

    const dmView = await get()
    expect(dmView.people.map((p) => p.id)).toContain(secret)
    expect(dmView.people.find((p) => p.id === celia)!.facts.map((f) => f.id)).toContain(hidden)

    await asUser(playerA)
    const view = await get()
    const text = JSON.stringify(view)
    expect(view.people.map((p) => p.id)).not.toContain(secret)
    expect(text).not.toContain('Es Isolde')
    expect(text).not.toContain('Sabe dónde está')
    expect(view.people.find((p) => p.id === celia)!.note).toBeNull()

    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'person', secret],
      /Unavailable/,
    )
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'fact', hidden],
      /Unavailable/,
    )
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'note', celia],
      /Unavailable/,
    )
    const personLog = await scalar<Json[]>(
      'select public.list_chronicle_person_history($1, $2) result',
      [campaignA, celia],
    )
    expect(JSON.stringify(personLog)).not.toContain('Es Isolde')
    expect(JSON.stringify(personLog)).not.toContain('Sabe dónde')

    await refused('select public.save_chronicle_person($1, $2, null, $3)', [
      campaignA,
      randomUUID(),
      JSON.stringify(person('Spy', { dm_only: true })),
    ])
    await refused(
      'select public.save_chronicle_person($1, $2, 1, $3)',
      [campaignA, secret, JSON.stringify(person('Leak'))],
      /Unavailable/,
    )
    await refused('select public.save_chronicle_note($1, $2, $3)', [campaignA, celia, 'mine'])
    await refused(
      'select public.save_chronicle_fact($1, $2, 1, $3)',
      [
        campaignA,
        hidden,
        JSON.stringify({
          person_id: celia,
          kind: 'milestone',
          body: 'x',
          from_episode: 1,
          dm_only: false,
        }),
      ],
      /Unavailable/,
    )
    await refused(
      'select public.save_chronicle_fact($1, $2, null, $3)',
      [
        campaignA,
        randomUUID(),
        JSON.stringify({
          person_id: secret,
          kind: 'milestone',
          body: 'x',
          from_episode: 1,
          dm_only: false,
        }),
      ],
      /Unavailable/,
    )
    await refused(
      'select public.delete_chronicle_fact($1, $2, 1)',
      [campaignA, hidden],
      /Unavailable/,
    )
    await refused(
      'select public.archive_chronicle_person($1, $2, 1, true)',
      [campaignA, secret],
      /Unavailable/,
    )

    await asUser(dmA)
    const dmLog = await history('fact', hidden)
    await asUser(playerA)
    await refused(
      'select public.restore_chronicle_revision($1, $2)',
      [campaignA, dmLog[0]!.id],
      /Unavailable/,
    )
  })

  it('archives instead of deleting, so references keep resolving, and unarchives', async () => {
    await asUser(playerA)
    const robberSaved = await savePerson(robber, null, person('R0B3R'))
    const archived = await scalar<Person>(
      'select public.archive_chronicle_person($1, $2, $3, true) result',
      [campaignA, robber, robberSaved.revision],
    )
    expect(archived.archived_at).not.toBeNull()
    const listed = (await get()).people.find((p) => p.id === robber)
    expect(listed).toMatchObject({ archived: true })
    const back = await scalar<Person>(
      'select public.archive_chronicle_person($1, $2, $3, false) result',
      [campaignA, robber, archived.revision],
    )
    expect(back.archived_at).toBeNull()
    expect((await history('person', robber)).map((e) => e.action)).toEqual([
      'unarchive',
      'archive',
      'create',
    ])
  })

  it('restores an earlier revision and a deleted fact as new changes', async () => {
    await asUser(playerA)
    const log = await history('person', celia)
    const created = log.find((entry) => entry.action === 'create')!
    const current = (await get()).people.find((p) => p.id === celia)!
    const restored = await scalar<Person>(
      'select public.restore_chronicle_revision($1, $2) result',
      [campaignA, created.id],
    )
    expect(restored).toMatchObject({ role: '', shape: 'circle', revision: current.revision + 1 })
    expect((await history('person', celia))[0]!.action).toBe('restore')

    const fact = (await get()).people
      .find((p) => p.id === celia)!
      .facts.find((f) => f.id === alive)!
    await db.query('select public.delete_chronicle_fact($1, $2, $3)', [
      campaignA,
      alive,
      fact.revision,
    ])
    expect(JSON.stringify(await get())).not.toContain('En un huevo de cristal')
    const deleted = (await history('fact', alive))[0]!
    expect(deleted.action).toBe('delete')
    await db.query('select public.restore_chronicle_revision($1, $2)', [campaignA, deleted.id])
    expect(JSON.stringify(await get())).toContain('En un huevo de cristal')
  })

  it('signals Player-visible changes', async () => {
    await asUser(playerA)
    const before = (await get()).revision
    await saveFact(egg, null, { person_id: celia, kind: 'status', status: 'dead', from_episode: 9 })
    expect((await get()).revision).toBe(before + 1)
    expect((await db.query('select campaign_id from public.chronicle_signals')).rows.length).toBe(1)
  })

  it('leaves deleting episodes to the DM', async () => {
    await asUser(playerA)
    await refused('select public.delete_chronicle_episode($1, $2, 1)', [campaignA, episode])
    await asUser(dmA)
    // Facts of episode 9 still name it (RYT-213 editing round: nothing is left pointing nowhere).
    await refused(
      'select public.delete_chronicle_episode($1, $2, 1)',
      [campaignA, episode],
      /Episode in use/,
    )
    const spare = randomUUID()
    await db.query('select public.save_chronicle_episode($1, $2, null, $3)', [
      campaignA,
      spare,
      JSON.stringify({ number: 30, title: 'Sin usar', played_on: null }),
    ])
    await db.query('select public.delete_chronicle_episode($1, $2, 1)', [campaignA, spare])
    expect((await get()).episodes.map((e) => e.number)).toEqual([9])
  })

  it('refuses outsiders and the DM of another campaign everywhere', async () => {
    const calls: [string, unknown[]][] = [
      ['select public.get_chronicles($1)', [campaignA]],
      [
        'select public.save_chronicle_person($1, $2, null, $3)',
        [campaignA, randomUUID(), JSON.stringify(person('X'))],
      ],
      ['select public.archive_chronicle_person($1, $2, 1, true)', [campaignA, celia]],
      ['select public.save_chronicle_note($1, $2, $3)', [campaignA, celia, 'x']],
      [
        'select public.save_chronicle_fact($1, $2, null, $3)',
        [
          campaignA,
          randomUUID(),
          JSON.stringify({
            person_id: celia,
            kind: 'milestone',
            body: 'x',
            from_episode: 1,
            dm_only: false,
          }),
        ],
      ],
      ['select public.delete_chronicle_fact($1, $2, 1)', [campaignA, egg]],
      [
        'select public.save_chronicle_episode($1, $2, null, $3)',
        [campaignA, randomUUID(), JSON.stringify({ number: 1 })],
      ],
      ['select public.delete_chronicle_episode($1, $2, 1)', [campaignA, randomUUID()]],
      ['select public.list_chronicle_history($1, $2, $3)', [campaignA, 'person', celia]],
      ['select public.list_chronicle_person_history($1, $2)', [campaignA, celia]],
      ['select public.restore_chronicle_revision($1, 1)', [campaignA]],
    ]
    for (const who of [outsider, dmB]) {
      await asUser(who)
      for (const [sql, args] of calls) await refused(sql, args)
      expect((await db.query('select * from public.chronicle_signals')).rows).toHaveLength(0)
    }
    // Campaign B's DM writing into B cannot reach a person of A.
    await asUser(dmB)
    await refused(
      'select public.save_chronicle_fact($1, $2, null, $3)',
      [
        campaignB,
        randomUUID(),
        JSON.stringify({
          person_id: celia,
          kind: 'milestone',
          body: 'x',
          from_episode: 1,
          dm_only: false,
        }),
      ],
      /Unavailable/,
    )
    await refused(
      'select public.save_chronicle_person($1, $2, 1, $3)',
      [campaignB, celia, JSON.stringify(person('Stolen'))],
      /Invalid request/,
    )
  })

  it('hides the whole history of anything the DM hides, also after it is deleted', async () => {
    const dorn = randomUUID()
    const quill = randomUUID()
    const twist = randomUUID()
    const moved = randomUUID()
    const later = randomUUID()
    const personHistory = (id: string) =>
      scalar<Json[]>('select public.list_chronicle_person_history($1, $2) result', [campaignA, id])
    const milestone = (person_id: string, body: string, extra: Json = {}) => ({
      person_id,
      kind: 'milestone',
      body,
      from_episode: 2,
      ...extra,
    })
    await asUser(playerA)
    await savePerson(dorn, null, person('Dorn'))
    await saveFact(twist, null, milestone(dorn, 'Public line'))
    await saveFact(moved, null, milestone(dorn, 'G public'))
    await saveFact(later, null, milestone(dorn, 'Visible'))

    // The DM rewrites a fact and hides it in one save: neither version reaches a Player.
    await asUser(dmA)
    await saveFact(twist, 1, milestone(dorn, 'TOP SECRET twist', { dm_only: true }))
    await asUser(playerA)
    let seen = JSON.stringify(await personHistory(dorn))
    expect(seen).not.toContain('TOP SECRET')
    expect(seen).not.toContain('Public line')
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'fact', twist],
      /Unavailable/,
    )

    // Deleting it keeps it hidden, and none of its revisions can be restored by a Player.
    await asUser(dmA)
    await db.query('select public.delete_chronicle_fact($1, $2, 2)', [campaignA, twist])
    const twistRevisions = (await history('fact', twist)).map((r) => r.id)
    expect(twistRevisions.length).toBeGreaterThan(1)
    await asUser(playerA)
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'fact', twist],
      /Unavailable/,
    )
    for (const id of twistRevisions)
      await refused(
        'select public.restore_chronicle_revision($1, $2)',
        [campaignA, id],
        /Unavailable/,
      )
    expect(JSON.stringify(await personHistory(dorn))).not.toContain('TOP SECRET')

    // A fact moved to a DM-only person and deleted leaks neither its text nor that person.
    await asUser(dmA)
    await savePerson(quill, null, person('Quill', { dm_only: true }))
    await saveFact(moved, 1, milestone(quill, 'G SECRET about Q'))
    await db.query('select public.delete_chronicle_fact($1, $2, 2)', [campaignA, moved])
    await asUser(playerA)
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'fact', moved],
      /Unavailable/,
    )
    seen = JSON.stringify(await personHistory(dorn))
    expect(seen).not.toContain(quill)
    expect(seen).not.toContain('G SECRET')
    expect(seen).not.toContain('G public')
    await refused(
      'select public.list_chronicle_person_history($1, $2)',
      [campaignA, quill],
      /Unavailable/,
    )

    // A Player can never hide what is already there.
    await refused(
      'select public.save_chronicle_fact($1, $2, 1, $3)',
      [
        campaignA,
        later,
        JSON.stringify({
          certainty: 'confirmed',
          ...milestone(dorn, 'Visible', { dm_only: true }),
        }),
      ],
      /Forbidden/,
    )
    await refused(
      'select public.save_chronicle_person($1, $2, 1, $3)',
      [campaignA, dorn, JSON.stringify(person('Dorn', { dm_only: true }))],
      /Forbidden/,
    )

    // Hiding a person hides its facts' history too.
    await asUser(dmA)
    await savePerson(dorn, 1, person('Dorn', { dm_only: true }))
    await asUser(playerA)
    await refused(
      'select public.list_chronicle_person_history($1, $2)',
      [campaignA, dorn],
      /Unavailable/,
    )
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'fact', later],
      /Unavailable/,
    )

    // The DM note never comes back through a Player's restore.
    await asUser(dmA)
    await db.query('select public.save_chronicle_note($1, $2, $3)', [
      campaignA,
      celia,
      'Fears fire',
    ])
    const [note] = await history('note', celia)
    await asUser(playerA)
    await refused(
      'select public.restore_chronicle_revision($1, $2)',
      [campaignA, note!.id],
      /Unavailable/,
    )
    await refused(
      'select public.list_chronicle_history($1, $2, $3)',
      [campaignA, 'note', celia],
      /Unavailable/,
    )

    // anon reaches none of the functions.
    await asAnon()
    for (const [sql, args] of [
      ['select public.list_chronicle_history($1, $2, $3)', [campaignA, 'person', celia]],
      ['select public.list_chronicle_person_history($1, $2)', [campaignA, celia]],
      ['select public.restore_chronicle_revision($1, 1)', [campaignA]],
      ['select public.save_chronicle_note($1, $2, $3)', [campaignA, celia, 'x']],
      ['select public.delete_chronicle_fact($1, $2, 1)', [campaignA, later]],
      ['select public.archive_chronicle_person($1, $2, 1, true)', [campaignA, celia]],
      ['select private.chronicle_element_visible($1, $2, $3, true)', [campaignA, 'fact', later]],
    ] as const)
      await refused(sql, [...args])
  })

  it('keeps a description of up to 600 characters, through history and restore (RYT-219)', async () => {
    await asUser(playerA)
    const id = randomUUID()
    const text = 'Altísimo y fortísimo. Le cuesta pensar, pero cuando pega, pega.'
    expect(await savePerson(id, null, person('Vakkrak', { description: text }))).toMatchObject({
      description: text,
      revision: 1,
    })
    // A client that does not send the key keeps the description.
    expect(await savePerson(id, 1, person('Vakkrak', { role: 'Monje' }))).toMatchObject({
      description: text,
      role: 'Monje',
    })
    expect((await savePerson(id, 2, person('Vakkrak', { description: '' }))).description).toBe('')
    const created = (await history('person', id)).find((entry) => entry.action === 'create')!
    const restored = await scalar<Person>(
      'select public.restore_chronicle_revision($1, $2) result',
      [campaignA, created.id],
    )
    expect(restored).toMatchObject({ description: text, revision: 4 })
    for (const description of ['x'.repeat(601), 12, null])
      await refused(
        'select public.save_chronicle_person($1, $2, 4, $3)',
        [campaignA, id, JSON.stringify(person('Vakkrak', { description }))],
        /Invalid request/,
      )

    await asUser(dmA)
    const hiddenOne = randomUUID()
    await savePerson(
      hiddenOne,
      null,
      person('Sombra', { description: 'Trabaja para Celia', dm_only: true }),
    )
    await asUser(playerA)
    expect(JSON.stringify(await get())).not.toContain('Trabaja para Celia')
    for (const payload of [person('Sombra'), person('Sombra', { description: 'Mía' })])
      await refused(
        'select public.save_chronicle_person($1, $2, 1, $3)',
        [campaignA, hiddenOne, JSON.stringify(payload)],
        /Unavailable/,
      )
    await refused(
      'select public.list_chronicle_person_history($1, $2)',
      [campaignA, hiddenOne],
      /Unavailable/,
    )

    // A person the DM hides later takes their description history out of a Player's sight.
    await asUser(dmA)
    const later = randomUUID()
    await savePerson(later, null, person('Bren', { description: 'Sabe usar arpones' }))
    await savePerson(later, 1, person('Bren', { dm_only: true }))
    await asUser(playerA)
    expect(JSON.stringify(await get())).not.toContain('Sabe usar arpones')
    await refused(
      'select public.list_chronicle_person_history($1, $2)',
      [campaignA, later],
      /Unavailable/,
    )

    for (const who of [outsider, dmB]) {
      await asUser(who)
      await refused('select public.save_chronicle_person($1, $2, null, $3)', [
        campaignA,
        randomUUID(),
        JSON.stringify(person('X', { description: 'Y' })),
      ])
    }
    await asAnon()
    await refused('select public.save_chronicle_person($1, $2, null, $3)', [
      campaignA,
      randomUUID(),
      JSON.stringify(person('X', { description: 'Y' })),
    ])
  })

  it('closes everything again for Players when the module is switched off', async () => {
    await setModules(campaignA, dmA, ['party'])
    await asUser(playerA)
    await refused('select public.get_chronicles($1)', [campaignA])
    expect((await db.query('select * from public.chronicle_signals')).rows).toHaveLength(0)
  })
})
