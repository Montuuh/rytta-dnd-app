import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-240: several chronicle writes as one step (ADR 068 decision 7): the conversion of a bundle
// of threads into one faction thread, all or nothing, with the checks of each write and its undo.
const db = new PGlite()
type Json = Record<string, unknown>
type Element = Json & { id: string; revision: number }
type Membership = Element & {
  person_id: string
  faction_id: string
  from_episode: number
  until_episode: number | null
  main: boolean
  dm_only: boolean
}
type Cast = {
  dm: boolean
  people: (Element & { name: string; kind: string; dm_only: boolean })[]
  memberships: Membership[]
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

let dmA: string, playerA: string, dmB: string, outsider: string
let campaignA: string, campaignB: string

const personPayload = (payload: Json = {}) => ({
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
})
const person = (id: string, payload: Json = {}, c = campaignA) =>
  scalar<Element & { kind: string }>(
    'select public.save_chronicle_person($1, $2, null, $3) result',
    [c, id, JSON.stringify(personPayload(payload))],
  )
const memberPayload = (person: string, faction: string, extra: Json = {}) => ({
  person_id: person,
  faction_id: faction,
  from_episode: 1,
  until_episode: null,
  main: false,
  dm_only: false,
  ...extra,
})
const saveMember = (id: string, revision: number | null, payload: Json, c = campaignA) =>
  scalar<Membership>('select public.save_chronicle_membership($1, $2, $3, $4) result', [
    c,
    id,
    revision,
    JSON.stringify(payload),
  ])
const cast = (c = campaignA) => scalar<Cast>('select public.get_chronicles($1) result', [c])
const history = (kind: string, id: string, c = campaignA) =>
  scalar<(Json & { id: number; action: string; snapshot: Json })[]>(
    'select public.list_chronicle_history($1, $2, $3) result',
    [c, kind, id],
  )

const party = randomUUID()
const court = randomUUID()
const coven = randomUUID()
const ana = randomUUID()
const bo = randomUUID()
const cy = randomUUID()
const evran = randomUUID()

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
  campaignA = await campaign(dmA, 'Astyr')
  campaignB = await campaign(dmB, 'Winter Keep')
  await join(campaignA, dmA, playerA)
  await asUser(dmA)
  await db.query('select public.set_campaign_modules($1, $2)', [campaignA, ['chronicles']])
  await person(party, { name: 'El grupo', kind: 'faction' })
  await person(court, { name: 'Corte', kind: 'faction' })
  await person(coven, { name: 'The coven', kind: 'faction', dm_only: true })
  await person(ana, { name: 'Ana' })
  await person(bo, { name: 'Bo' })
  await person(cy, { name: 'Cy' })
  await person(evran, { name: 'Evran' })
}, 180000)
afterAll(() => db.close())

type Op = {
  element: string
  action: string
  id: string
  revision: number | null
  payload?: Json
}
const batch = (ops: Op[], c = campaignA) =>
  scalar<(Element & Json)[]>('select public.apply_chronicle_batch($1, $2) result', [
    c,
    JSON.stringify(ops),
  ])
let kindId: string
const threadPayload = (from: string, to: string, extra: Json = {}) => ({
  from_person: from,
  to_person: to,
  kind_id: kindId,
  motive: 'Nos paga',
  certainty: 'confirmed',
  from_episode: 5,
  until_episode: null,
  picture_id: null,
  dm_only: false,
  ...extra,
})
const saveThread = (id: string, payload: Json, c = campaignA) =>
  scalar<Element & Json>('select public.save_chronicle_thread($1, $2, null, $3) result', [
    c,
    id,
    JSON.stringify(payload),
  ])
const threadIds = async (c = campaignA) =>
  (
    await scalar<{ threads: { id: string }[] }>(
      "select public.get_chronicle_map($1, 'es') result",
      [c],
    )
  ).threads
    .map((t) => t.id)
    .sort()

describe('chronicle batches (RYT-240)', () => {
  beforeAll(async () => {
    await asUser(dmA)
    kindId = (
      await scalar<{ id: string }[]>(
        "select (public.get_chronicle_map($1, 'es')->'kinds') result",
        [campaignA],
      )
    )[0]!.id
  })

  it('keeps anon, outsiders and the DM of another campaign out', async () => {
    const ops = [
      {
        element: 'thread',
        action: 'save',
        id: randomUUID(),
        revision: null,
        payload: threadPayload(evran, party),
      },
    ]
    await asAnon()
    await refused('select public.apply_chronicle_batch($1, $2)', [campaignA, JSON.stringify(ops)])
    for (const who of [outsider, dmB]) {
      await asUser(who)
      await refused('select public.apply_chronicle_batch($1, $2)', [campaignA, JSON.stringify(ops)])
    }
    // The other DM's own campaign does not reach these entries either.
    await asUser(dmB)
    await expect(batch(ops, campaignB)).rejects.toThrow(/Unavailable/)
    await asUser(dmA)
    expect(await threadIds()).toEqual([])
  })

  it('turns a bundle into one faction thread with the memberships, and undoes it', async () => {
    await asUser(dmA)
    const members = await Promise.all(
      [ana, bo, cy].map((who) =>
        saveMember(randomUUID(), null, memberPayload(who, party, { main: true })),
      ),
    )
    const copies = await Promise.all(
      [
        [ana, 5, null],
        [bo, 5, 9],
        [cy, 6, null],
      ].map(([who, from, until]) =>
        saveThread(
          randomUUID(),
          threadPayload(evran, who as string, { from_episode: from, until_episode: until }),
        ),
      ),
    )
    const faction = randomUUID()
    const answers = await batch([
      {
        element: 'thread',
        action: 'save',
        id: faction,
        revision: null,
        payload: threadPayload(evran, party),
      },
      ...copies.map((t) => ({
        element: 'thread',
        action: 'delete',
        id: t.id,
        revision: t.revision,
      })),
      {
        element: 'membership',
        action: 'save',
        id: members[1]!.id,
        revision: members[1]!.revision,
        payload: memberPayload(bo, party, { main: true, until_episode: 9 }),
      },
      {
        element: 'membership',
        action: 'save',
        id: members[2]!.id,
        revision: members[2]!.revision,
        payload: memberPayload(cy, party, { main: true, from_episode: 6 }),
      },
    ])
    expect(answers).toHaveLength(6)
    expect(answers[0]).toMatchObject({ id: faction, revision: 1, to_person: party })
    expect(answers[1]).toMatchObject({ deleted: true })
    expect(answers[4]).toMatchObject({ until_episode: 9, revision: 2 })
    expect(await threadIds()).toEqual([faction])
    const deletions = await history('thread', copies[0]!.id)
    expect(deletions[0]).toMatchObject({ action: 'delete' })

    // Undo: the inverse batch puts back the copies with their ids and the memberships as they were.
    await batch([
      { element: 'thread', action: 'delete', id: faction, revision: 1 },
      ...copies.map((t) => ({
        element: 'thread',
        action: 'save',
        id: t.id,
        revision: null,
        payload: threadPayload(evran, t.to_person as string, {
          from_episode: t.from_episode,
          until_episode: t.until_episode,
        }),
      })),
      {
        element: 'membership',
        action: 'save',
        id: members[1]!.id,
        revision: 2,
        payload: memberPayload(bo, party, { main: true }),
      },
      {
        element: 'membership',
        action: 'save',
        id: members[2]!.id,
        revision: 2,
        payload: memberPayload(cy, party, { main: true }),
      },
    ])
    expect(await threadIds()).toEqual(copies.map((t) => t.id).sort())
    const after = (await cast()).memberships.filter((m) => m.faction_id === party)
    expect(after.every((m) => m.from_episode === 1 && m.until_episode === null)).toBe(true)

    // Clean up for the next tests.
    await batch([
      ...copies.map((t) => ({ element: 'thread', action: 'delete', id: t.id, revision: 1 })),
      ...after.map((m) => ({
        element: 'membership',
        action: 'delete',
        id: m.id,
        revision: m.revision,
      })),
    ])
  })

  it('writes nothing when one operation fails', async () => {
    await asUser(dmA)
    const copy = await saveThread(randomUUID(), threadPayload(evran, ana))
    const created = randomUUID()
    await expect(
      batch([
        {
          element: 'thread',
          action: 'save',
          id: created,
          revision: null,
          payload: threadPayload(evran, party),
        },
        { element: 'thread', action: 'delete', id: copy.id, revision: copy.revision + 1 },
      ]),
    ).rejects.toThrow(/Stale revision/)
    expect(await threadIds()).toEqual([copy.id])
    // The same batch applied twice: the second run fails at its first revision check.
    const ops = [
      { element: 'thread', action: 'delete', id: copy.id, revision: copy.revision },
      {
        element: 'thread',
        action: 'save',
        id: created,
        revision: null,
        payload: threadPayload(evran, party),
      },
    ]
    await batch(ops)
    await expect(
      batch([
        {
          element: 'thread',
          action: 'save',
          id: created,
          revision: 2,
          payload: threadPayload(evran, party, { motive: 'Nos pagó' }),
        },
      ]),
    ).rejects.toThrow(/Stale revision/)
    await batch([{ element: 'thread', action: 'delete', id: created, revision: 1 }])
  })

  it('refuses malformed batches', async () => {
    await asUser(dmA)
    const save = {
      element: 'thread',
      action: 'save',
      id: randomUUID(),
      revision: null,
      payload: threadPayload(evran, party),
    }
    for (const ops of [
      [],
      Array.from({ length: 401 }, () => ({ ...save, id: randomUUID() })),
      [{ ...save, element: 'kind' }],
      [{ ...save, element: 'person', action: 'delete' }],
      [{ ...save, payload: null }],
      [{ ...save, revision: 'one' }],
      [{ ...save, revision: 1.5 }],
      [{ ...save, revision: 1e30 }],
      // One write per element in a batch.
      [save, { ...save, revision: 1 }],
      ['thread'],
    ])
      await expect(batch(ops as Op[])).rejects.toThrow(/Invalid request/)
    await expect(
      scalar('select public.apply_chronicle_batch($1, $2) result', [campaignA, '{}']),
    ).rejects.toThrow(/Invalid request/)
    expect(await threadIds()).toEqual([])
  })

  it('lets a Player convert what they see and refuses anything hidden, writing nothing', async () => {
    await asUser(dmA)
    const seen = await saveThread(randomUUID(), threadPayload(evran, ana))
    const hidden = await saveThread(randomUUID(), threadPayload(evran, bo, { dm_only: true }))
    const toCoven = await saveThread(randomUUID(), threadPayload(evran, coven))
    await asUser(playerA)
    const faction = randomUUID()
    const create = {
      element: 'thread',
      action: 'save',
      id: faction,
      revision: null,
      payload: threadPayload(evran, party),
    }
    await expect(
      batch([
        create,
        { element: 'thread', action: 'delete', id: hidden.id, revision: hidden.revision },
      ]),
    ).rejects.toThrow(/Unavailable/)
    await expect(
      batch([
        create,
        { element: 'thread', action: 'delete', id: toCoven.id, revision: toCoven.revision },
      ]),
    ).rejects.toThrow(/Unavailable/)
    await expect(
      batch([{ ...create, payload: threadPayload(evran, party, { dm_only: true }) }]),
    ).rejects.toThrow(/Forbidden/)
    await expect(
      batch([
        create,
        {
          element: 'membership',
          action: 'save',
          id: randomUUID(),
          revision: null,
          payload: memberPayload(ana, coven),
        },
      ]),
    ).rejects.toThrow(/Unavailable/)
    // A Player never turns an entry into a faction.
    const cyNow = (await cast()).people.find((p) => p.id === cy)!
    await expect(
      batch([
        create,
        {
          element: 'person',
          action: 'save',
          id: cy,
          revision: cyNow.revision,
          payload: personPayload({ name: 'Cy', kind: 'faction' }),
        },
      ]),
    ).rejects.toThrow(/Forbidden/)
    await asUser(dmA)
    expect(await threadIds()).toEqual([seen.id, hidden.id, toCoven.id].sort())
    await asUser(playerA)
    const done = await batch([
      create,
      { element: 'thread', action: 'delete', id: seen.id, revision: seen.revision },
    ])
    expect(done[0]).toMatchObject({ id: faction })
    await asUser(dmA)
    expect(await threadIds()).toEqual([faction, hidden.id, toCoven.id].sort())
  })

  it('turns a group entry into a faction, keeping its threads and history', async () => {
    await asUser(dmA)
    const crows = randomUUID()
    const made = await person(crows, { name: 'Los cuervos' })
    const kept = await saveThread(randomUUID(), threadPayload(evran, crows))
    const answers = await batch([
      {
        element: 'person',
        action: 'save',
        id: crows,
        revision: made.revision,
        payload: personPayload({ name: 'Los cuervos', kind: 'faction' }),
      },
    ])
    expect(answers[0]).toMatchObject({ kind: 'faction', revision: made.revision + 1 })
    expect(await threadIds()).toContain(kept.id)
    const log = await history('person', crows)
    expect(log.map((entry) => entry.action)).toEqual(['update', 'create'])
    // Back to a person, as the undo does, then a module switch closes it to Players.
    await batch([
      {
        element: 'person',
        action: 'save',
        id: crows,
        revision: made.revision + 1,
        payload: personPayload({ name: 'Los cuervos', kind: 'person' }),
      },
    ])
    await db.query('select public.set_campaign_modules($1, $2)', [campaignA, []])
    await asUser(playerA)
    await refused('select public.apply_chronicle_batch($1, $2)', [
      campaignA,
      JSON.stringify([
        { element: 'thread', action: 'delete', id: kept.id, revision: kept.revision },
      ]),
    ])
    await asUser(dmA)
    await db.query('select public.set_campaign_modules($1, $2)', [campaignA, ['chronicles']])
  })

  it('signals readers once per batch, takes 400 writes from the DM and 100 from a Player', async () => {
    await asUser(dmA)
    const signal = () =>
      scalar<number>("select coalesce((public.get_chronicles($1)->>'revision')::int, 0) result", [
        campaignA,
      ])
    const before = await signal()
    const many = Array.from({ length: 400 }, () => randomUUID())
    await batch(
      many.map((id) => ({
        element: 'thread',
        action: 'save',
        id,
        revision: null,
        payload: threadPayload(evran, party),
      })),
    )
    expect(await signal()).toBe(before + 1)
    await asUser(playerA)
    await expect(
      batch(
        many.slice(0, 101).map((id) => ({ element: 'thread', action: 'delete', id, revision: 1 })),
      ),
    ).rejects.toThrow(/Invalid request/)
    await batch(
      many.slice(0, 100).map((id) => ({ element: 'thread', action: 'delete', id, revision: 1 })),
    )
    await asUser(dmA)
    await batch(
      many.slice(100).map((id) => ({ element: 'thread', action: 'delete', id, revision: 1 })),
    )
    expect(await threadIds()).not.toContain(many[0])
  })

  it('lets a Player batch only new people, two at most, and answers them without DM fields', async () => {
    await asUser(dmA)
    const ana_ = (await cast()).people.find((p) => p.id === ana)!
    await asUser(playerA)
    await expect(
      batch([
        {
          element: 'person',
          action: 'save',
          id: ana,
          revision: ana_.revision,
          payload: personPayload({ name: 'Ana' }),
        },
      ]),
    ).rejects.toThrow(/Forbidden/)
    const three = [randomUUID(), randomUUID(), randomUUID()]
    await expect(
      batch(
        three.map((id) => ({
          element: 'person',
          action: 'save',
          id,
          revision: null,
          payload: personPayload({ name: 'New' }),
        })),
      ),
    ).rejects.toThrow(/Forbidden/)
    const guild = randomUUID()
    const newcomer = randomUUID()
    const made = await batch([
      {
        element: 'person',
        action: 'save',
        id: guild,
        revision: null,
        payload: personPayload({ name: 'The guild', kind: 'faction' }),
      },
      {
        element: 'person',
        action: 'save',
        id: newcomer,
        revision: null,
        payload: personPayload({ name: 'Newcomer' }),
      },
      {
        element: 'membership',
        action: 'save',
        id: randomUUID(),
        revision: null,
        payload: memberPayload(newcomer, guild, { main: true }),
      },
    ])
    expect(made[0]).toMatchObject({ kind: 'faction', note: null })
    expect(made[1]).toMatchObject({ name: 'Newcomer', note: null })
    // A hidden membership stays out of reach, and the other campaign's ids are refused.
    await asUser(dmA)
    const secret = await saveMember(randomUUID(), null, memberPayload(cy, party, { dm_only: true }))
    await asUser(playerA)
    await expect(
      batch([
        { element: 'membership', action: 'delete', id: secret.id, revision: secret.revision },
      ]),
    ).rejects.toThrow(/Unavailable/)
    await asUser(dmB)
    const theirs = randomUUID()
    await scalar('select public.save_chronicle_person($1, $2, null, $3) result', [
      campaignB,
      theirs,
      JSON.stringify(personPayload({ name: 'Theirs' })),
    ])
    await asUser(dmA)
    await expect(
      batch([
        {
          element: 'person',
          action: 'save',
          id: theirs,
          revision: 1,
          payload: personPayload({ name: 'Mine now' }),
        },
      ]),
    ).rejects.toThrow(/Invalid request/)
  })
})
