import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-238: factions in Crónicas (ADR 068). Faction entries, memberships with episodes, threads to
// a faction, hidden ones never reaching a Player, history and restore, and the conversion of the
// faction text.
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
let campaignA: string, campaignB: string, campaignC: string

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
const editPerson = (id: string, revision: number, payload: Json, c = campaignA) =>
  scalar<Element & { kind: string }>('select public.save_chronicle_person($1, $2, $3, $4) result', [
    c,
    id,
    revision,
    JSON.stringify(personPayload(payload)),
  ])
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
const deleteMember = (id: string, revision: number, c = campaignA) =>
  scalar<Json>('select public.delete_chronicle_membership($1, $2, $3) result', [c, id, revision])
const cast = (c = campaignA) => scalar<Cast>('select public.get_chronicles($1) result', [c])
const history = (kind: string, id: string, c = campaignA) =>
  scalar<(Json & { id: number; action: string; snapshot: Json })[]>(
    'select public.list_chronicle_history($1, $2, $3) result',
    [c, kind, id],
  )
const restore = (revision: number, c = campaignA) =>
  scalar<Element & Json>('select public.restore_chronicle_revision($1, $2) result', [c, revision])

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
  campaignC = await campaign(dmA, 'Old record')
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

describe('chronicle factions (RYT-238)', () => {
  it('keeps memberships closed to clients and anon out of the new functions', async () => {
    await asUser(dmA)
    await refused('select * from public.chronicle_memberships')
    await refused('select private.chronicle_membership_secret($1)', [randomUUID()])
    await refused('select private.chronicle_convert_faction_texts($1)', [campaignA])
    await asAnon()
    await refused('select public.save_chronicle_membership($1, $2, null, $3)', [
      campaignA,
      randomUUID(),
      JSON.stringify(memberPayload(ana, party)),
    ])
    await refused('select public.delete_chronicle_membership($1, $2, 1)', [campaignA, randomUUID()])
    await refused('select public.get_chronicles($1)', [campaignA])
    await refused("select public.list_chronicle_history($1, 'membership', $2)", [
      campaignA,
      randomUUID(),
    ])
    await refused('select public.restore_chronicle_revision($1, 1)', [campaignA])
  })

  it('refuses outsiders and the DM of another campaign', async () => {
    await asUser(dmA)
    const kept = await saveMember(randomUUID(), null, memberPayload(cy, court))
    for (const who of [outsider, dmB]) {
      await asUser(who)
      await refused('select public.get_chronicles($1)', [campaignA])
      await refused('select public.save_chronicle_membership($1, $2, null, $3)', [
        campaignA,
        randomUUID(),
        JSON.stringify(memberPayload(ana, party)),
      ])
      await refused('select public.delete_chronicle_membership($1, $2, $3)', [
        campaignA,
        kept.id,
        kept.revision,
      ])
      await refused("select public.list_chronicle_history($1, 'membership', $2)", [
        campaignA,
        kept.id,
      ])
    }
    // The other campaign's DM cannot use their own campaign id to reach these entries either.
    await asUser(dmB)
    await expect(
      saveMember(randomUUID(), null, memberPayload(ana, party), campaignB),
    ).rejects.toThrow(/Unavailable/)
  })

  it('stores faction entries, memberships with episodes and threads to a faction', async () => {
    await asUser(dmA)
    const joined = await saveMember(
      randomUUID(),
      null,
      memberPayload(ana, party, { from_episode: 1, until_episode: 9, main: true }),
    )
    expect(joined).toMatchObject({ from_episode: 1, until_episode: 9, main: true, revision: 1 })
    const kind = await scalar<{ id: string }[]>(
      "select (public.get_chronicle_map($1, 'es')->'kinds') result",
      [campaignA],
    )
    const thread = await scalar<Element>(
      'select public.save_chronicle_thread($1, $2, null, $3) result',
      [
        campaignA,
        randomUUID(),
        JSON.stringify({
          from_person: evran,
          to_person: party,
          kind_id: kind[0]!.id,
          motive: 'Nos paga',
          certainty: 'confirmed',
          from_episode: 5,
          until_episode: null,
          picture_id: null,
          dm_only: false,
        }),
      ],
    )
    expect(thread.revision).toBe(1)
    const data = await cast()
    expect(data.people.find((p) => p.id === party)?.kind).toBe('faction')
    expect(data.people.find((p) => p.id === ana)?.kind).toBe('person')
    expect(data.memberships.find((m) => m.id === joined.id)).toMatchObject({
      person_id: ana,
      faction_id: party,
    })
    // A client from before factions saves a person without 'kind' and keeps the faction a faction.
    const before = data.people.find((p) => p.id === party)!
    const kept = await scalar<Element & { kind: string }>(
      'select public.save_chronicle_person($1, $2, $3, $4) result',
      [
        campaignA,
        party,
        before.revision,
        JSON.stringify({
          name: 'El grupo',
          aliases: [],
          role: 'The party',
          faction: '',
          place: '',
          played_by: '',
          shape: 'circle',
          size: 2,
          first_episode: null,
          dm_only: false,
        }),
      ],
    )
    expect(kept.kind).toBe('faction')
  })

  it('checks revisions, keeps creation idempotent and keeps one main faction per person', async () => {
    await asUser(dmA)
    const id = randomUUID()
    const first = await saveMember(
      id,
      null,
      memberPayload(bo, party, { from_episode: 6, main: true }),
    )
    expect(
      await saveMember(id, null, memberPayload(bo, party, { from_episode: 6, main: true })),
    ).toMatchObject({
      id,
      revision: 1,
    })
    await expect(
      saveMember(id, null, memberPayload(bo, party, { from_episode: 7 })),
    ).rejects.toThrow(/Stale revision/)
    await expect(saveMember(id, 5, memberPayload(bo, party, { from_episode: 7 }))).rejects.toThrow(
      /Stale revision/,
    )
    const second = await saveMember(randomUUID(), null, memberPayload(bo, court, { main: true }))
    expect(second.main).toBe(true)
    const all = (await cast()).memberships.filter((m) => m.person_id === bo)
    expect(all.find((m) => m.id === first.id)).toMatchObject({ main: false, revision: 2 })
    await expect(
      saveMember(
        randomUUID(),
        null,
        memberPayload(bo, party, { from_episode: 8, until_episode: 12 }),
      ),
    ).rejects.toThrow(/Membership overlaps/)
    // After the first one ends, joining again is fine.
    const back = await saveMember(
      id,
      2,
      memberPayload(bo, party, { from_episode: 6, until_episode: 8 }),
    )
    expect(back.revision).toBe(3)
    await saveMember(randomUUID(), null, memberPayload(bo, party, { from_episode: 10 }))
  })

  it('joins only people to factions and keeps kinds in use', async () => {
    await asUser(dmA)
    await expect(saveMember(randomUUID(), null, memberPayload(ana, evran))).rejects.toThrow(
      /Invalid request/,
    )
    await expect(saveMember(randomUUID(), null, memberPayload(party, court))).rejects.toThrow(
      /Invalid request/,
    )
    await expect(saveMember(randomUUID(), null, memberPayload(ana, ana))).rejects.toThrow(
      /Invalid request/,
    )
    const faction = (await cast()).people.find((p) => p.id === party)!
    await expect(
      editPerson(party, faction.revision, { name: 'El grupo', kind: 'person' }),
    ).rejects.toThrow(/Faction in use/)
    const member = (await cast()).people.find((p) => p.id === ana)!
    await expect(
      editPerson(ana, member.revision, { name: 'Ana', kind: 'faction' }),
    ).rejects.toThrow(/Faction in use/)
    await expect(editPerson(ana, member.revision, { name: 'Ana', kind: 'band' })).rejects.toThrow(
      /Invalid request/,
    )
  })

  it('lets a Player edit what they see and never reveals a hidden faction or membership', async () => {
    await asUser(dmA)
    const hiddenMember = await saveMember(
      randomUUID(),
      null,
      memberPayload(cy, party, { dm_only: true }),
    )
    const inCoven = await saveMember(randomUUID(), null, memberPayload(ana, coven))
    await asUser(playerA)
    const data = await cast()
    expect(data.dm).toBe(false)
    expect(data.people.some((p) => p.id === coven)).toBe(false)
    const ids = data.memberships.map((m) => m.id)
    expect(ids).not.toContain(hiddenMember.id)
    expect(ids).not.toContain(inCoven.id)
    expect(JSON.stringify(data)).not.toContain(coven)
    // The overlap check weighs only what the Player sees: no error tells them about Cy's hidden one.
    const own = await saveMember(randomUUID(), null, memberPayload(cy, party, { from_episode: 3 }))
    expect(own.dm_only).toBe(false)
    await expect(
      saveMember(randomUUID(), null, memberPayload(evran, party, { dm_only: true })),
    ).rejects.toThrow(/Forbidden/)
    await expect(saveMember(randomUUID(), null, memberPayload(evran, coven))).rejects.toThrow(
      /Unavailable/,
    )
    await expect(
      saveMember(hiddenMember.id, hiddenMember.revision, memberPayload(cy, party)),
    ).rejects.toThrow(/Unavailable/)
    await expect(deleteMember(hiddenMember.id, hiddenMember.revision)).rejects.toThrow(
      /Unavailable/,
    )
    await expect(deleteMember(inCoven.id, inCoven.revision)).rejects.toThrow(/Unavailable/)
    await expect(history('membership', hiddenMember.id)).rejects.toThrow(/Unavailable/)
    // A Player edits and deletes a visible membership.
    const edited = await saveMember(
      own.id,
      own.revision,
      memberPayload(cy, party, { from_episode: 4 }),
    )
    expect(edited.revision).toBe(2)
    expect(await deleteMember(own.id, edited.revision)).toMatchObject({ deleted: true })
  })

  it('leaves the kind of an existing entry and a hidden main faction to the DM', async () => {
    await asUser(dmA)
    const solo = randomUUID()
    await person(solo, { name: 'Solo' })
    const hiddenMain = await saveMember(
      randomUUID(),
      null,
      memberPayload(solo, court, { main: true, dm_only: true }),
    )
    await asUser(playerA)
    // A Player creates a faction, but never turns an existing entry into one or back.
    const guild = randomUUID()
    expect((await person(guild, { name: 'Guild', kind: 'faction' })).kind).toBe('faction')
    const seen = (await cast()).people.find((p) => p.id === solo)!
    await expect(
      editPerson(solo, seen.revision, { name: 'Solo', kind: 'faction' }),
    ).rejects.toThrow(/Forbidden/)
    const visibleParty = (await cast()).people.find((p) => p.id === party)!
    await expect(
      editPerson(party, visibleParty.revision, { name: 'El grupo', kind: 'person' }),
    ).rejects.toThrow(/Forbidden/)
    // A Player's main membership leaves the hidden main one untouched.
    const own = await saveMember(randomUUID(), null, memberPayload(solo, guild, { main: true }))
    expect(own.main).toBe(true)
    await asUser(dmA)
    expect((await cast()).memberships.find((m) => m.id === hiddenMain.id)).toMatchObject({
      main: true,
      revision: 1,
    })
    // The DM's own main save demotes every other one.
    await saveMember(hiddenMain.id, 1, memberPayload(solo, court, { main: true, dm_only: true }))
    expect((await cast()).memberships.find((m) => m.id === own.id)).toMatchObject({ main: false })
  })

  it('closes memberships to Players when the DM switches the module off', async () => {
    await asUser(dmA)
    await db.query('select public.set_campaign_modules($1, $2)', [campaignA, []])
    await asUser(playerA)
    await refused('select public.get_chronicles($1)', [campaignA])
    await refused('select public.save_chronicle_membership($1, $2, null, $3)', [
      campaignA,
      randomUUID(),
      JSON.stringify(memberPayload(evran, court)),
    ])
    await asUser(dmA)
    await db.query('select public.set_campaign_modules($1, $2)', [campaignA, ['chronicles']])
  })

  it('restores a deleted membership from its history', async () => {
    await asUser(playerA)
    const id = randomUUID()
    const made = await saveMember(id, null, memberPayload(evran, court, { from_episode: 2 }))
    await deleteMember(id, made.revision)
    const log = await history('membership', id)
    expect(log.map((r) => r.action)).toEqual(['delete', 'create'])
    const back = await restore(log[1]!.id)
    expect(back).toMatchObject({ id, person_id: evran, faction_id: court, from_episode: 2 })
    expect((await history('membership', id))[0]!.action).toBe('restore')
  })

  it('hides the history of memberships once the DM hides their faction', async () => {
    await asUser(dmA)
    const temp = randomUUID()
    await person(temp, { name: 'Smugglers', kind: 'faction' })
    const id = randomUUID()
    await saveMember(id, null, memberPayload(evran, temp))
    await asUser(playerA)
    expect((await history('membership', id)).length).toBe(1)
    await asUser(dmA)
    const faction = (await cast()).people.find((p) => p.id === temp)!
    await editPerson(temp, faction.revision, { name: 'Smugglers', kind: 'faction', dm_only: true })
    await asUser(playerA)
    expect((await cast()).memberships.some((m) => m.id === id)).toBe(false)
    await expect(history('membership', id)).rejects.toThrow(/Unavailable/)
  })

  it('turns faction texts into factions and main memberships once', async () => {
    await asUser(dmA)
    const people = {
      vak: randomUUID(),
      lilia: randomUUID(),
      ghost: randomUUID(),
      merc: randomUUID(),
      john: randomUUID(),
      lone: randomUUID(),
      hid: randomUUID(),
    }
    await person(people.vak, { name: 'Vakkrak', faction: 'El grupo', first_episode: 1 }, campaignC)
    await person(people.lilia, { name: 'Lilia', faction: 'el grupo ', first_episode: 9 }, campaignC)
    await person(people.ghost, { name: 'Ghost', faction: 'El grupo', dm_only: true }, campaignC)
    await person(people.merc, { name: 'Mercenarios', faction: 'Mercenarios' }, campaignC)
    await person(
      people.john,
      { name: 'El capitán John', faction: 'Mercenarios', first_episode: 9 },
      campaignC,
    )
    await person(people.lone, { name: 'Lone' }, campaignC)
    await person(people.hid, { name: 'Hidden one', faction: 'Cult', dm_only: true }, campaignC)
    await asSystem()
    expect(
      await scalar<number>('select private.chronicle_convert_faction_texts($1) result', [
        campaignC,
      ]),
    ).toBe(5)
    expect(
      await scalar<number>('select private.chronicle_convert_faction_texts($1) result', [
        campaignC,
      ]),
    ).toBe(0)
    await asUser(dmA)
    const data = await cast(campaignC)
    const factions = data.people.filter((p) => p.kind === 'faction')
    expect(factions.map((p) => p.name).sort()).toEqual(['Cult', 'El grupo', 'Mercenarios'])
    expect(factions.find((p) => p.name === 'Mercenarios')!.id).toBe(people.merc)
    expect(factions.find((p) => p.name === 'Cult')!.dm_only).toBe(true)
    expect(factions.find((p) => p.name === 'El grupo')!.dm_only).toBe(false)
    const party = factions.find((p) => p.name === 'El grupo')!.id
    const of = (id: string) => data.memberships.filter((m) => m.person_id === id)
    expect(of(people.vak)).toMatchObject([
      { faction_id: party, from_episode: 1, main: true, until_episode: null },
    ])
    expect(of(people.lilia)).toMatchObject([{ faction_id: party, from_episode: 9, main: true }])
    expect(of(people.ghost)).toMatchObject([{ faction_id: party, from_episode: 1 }])
    expect(of(people.john)).toMatchObject([{ faction_id: people.merc, from_episode: 9 }])
    expect(of(people.lone)).toEqual([])
    expect(of(people.merc)).toEqual([])
    // A Player of that campaign would not learn about the hidden member's membership.
    await asSystem()
    expect(
      await scalar<boolean>(
        'select private.chronicle_membership_secret((select id from public.chronicle_memberships where person_id = $1)) result',
        [people.ghost],
      ),
    ).toBe(true)
  })

  it('clears a deleted account from membership authors', async () => {
    await asSystem()
    const def = await scalar<string>(
      "select pg_get_functiondef('public.delete_my_account(text,uuid)'::regprocedure) result",
    )
    expect(def).toContain('public.chronicle_memberships set updated_by = null')
    expect(def).toContain('public.chronicle_memberships set created_by = null')
  })
})
