import { describe, expect, it } from 'vitest'
import type { Membership } from './chronicle'
import { factionsOf, inheritedThreads, membersAt } from './factions'
import type { Thread } from './threads'

// The three bundles of the production Astyr map on 17 December 2026: 24 stored threads from Evran,
// Gobta and Conga to every member of El grupo, which one thread per faction must give back exactly.
let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const party = id()
const [evran, gobta, conga] = [id(), id(), id()]
const members = {
  leovigildo: [1, 9],
  robert: [1, 9],
  mauro: [1, null],
  serrano: [1, null],
  vakkrak: [1, null],
  bio: [6, null],
  lilia: [9, null],
  vera: [9, null],
} as const
const ids = Object.fromEntries(Object.keys(members).map((name) => [name, id()])) as Record<
  keyof typeof members,
  string
>
const [service, pact, alliance] = [id(), id(), id()]

const thread = (
  from: string,
  to: string,
  kind: string,
  motive: string,
  start: number,
  until: number | null = null,
): Thread => ({
  id: id(),
  from_person: from,
  to_person: to,
  kind_id: kind,
  motive,
  certainty: 'confirmed',
  from_episode: start,
  until_episode: until,
  picture: null,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-17T00:00:00Z',
  updated_by: null,
})
const memberships: Membership[] = Object.entries(members).map(([name, [start, until]]) => ({
  id: id(),
  person_id: ids[name as keyof typeof members],
  faction_id: party,
  from_episode: start,
  until_episode: until,
  main: true,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-17T00:00:00Z',
  updated_by: null,
}))
const people = [
  { id: party, kind: 'faction' as const },
  ...[evran, gobta, conga, ...Object.values(ids)].map((p) => ({ id: p, kind: 'person' as const })),
]

// What production stores today, one row per copy: [anchor, member, from, until].
const stored: [string, keyof typeof members, number, number | null][] = [
  ...(['evran', 'gobta', 'conga'] as const).flatMap((anchor) => {
    const start = anchor === 'gobta' ? 3 : 5
    const a = { evran, gobta, conga }[anchor]
    return (Object.keys(members) as (keyof typeof members)[])
      .filter((m) => !(anchor === 'conga' && m === 'serrano'))
      .map(
        (m) =>
          [a, m, Math.max(start, members[m][0]), members[m][1]] as [
            string,
            keyof typeof members,
            number,
            number | null,
          ],
      )
  }),
]

describe('faction threads (RYT-238)', () => {
  const factionThreads = [
    thread(evran, party, service, 'Nos paga', 5),
    thread(gobta, party, pact, 'Juró seguirnos hasta la muerte', 3),
    thread(conga, party, alliance, 'Socia en La Mano Hundida', 5),
  ]
  const serranosOwn = thread(conga, ids.serrano, alliance, 'llevan juntos La Mano Hundida', 5)

  it('gives back the 24 Astyr threads from three faction threads, Serrano keeping his own', () => {
    const got = inheritedThreads([...factionThreads, serranosOwn], memberships, people)
    expect(got).toHaveLength(23)
    const shape = got.map((t) => [t.other_id, t.person_id, t.from_episode, t.until_episode])
    expect(shape.sort()).toEqual(
      stored.map(([a, m, from, until]) => [a, ids[m], from, until]).sort(),
    )
    expect(got.every((t) => t.faction_id === party)).toBe(true)
    // With Serrano's own thread, the 24 stored threads are exactly covered.
    expect(got.length + 1).toBe(24)
  })

  it('lets an own thread cut only the episodes it holds', () => {
    const shortOwn = thread(conga, ids.serrano, alliance, 'socios un tiempo', 6, 8)
    const got = inheritedThreads([factionThreads[2]!, shortOwn], memberships, people).filter(
      (t) => t.person_id === ids.serrano,
    )
    expect(got.map((t) => [t.from_episode, t.until_episode])).toEqual([
      [5, 6],
      [8, null],
    ])
    // A thread of another kind does not cut anything.
    const otherKind = thread(conga, ids.serrano, service, '', 1)
    expect(
      inheritedThreads([factionThreads[2]!, otherKind], memberships, people).filter(
        (t) => t.person_id === ids.serrano,
      ),
    ).toHaveLength(1)
  })

  it('reaches members of a faction at either end of the thread and skips the other end', () => {
    const fromParty = thread(party, evran, service, 'le sirven', 2)
    const got = inheritedThreads([fromParty], memberships, people)
    expect(got).toHaveLength(8)
    expect(new Set(got.map((t) => t.other_id))).toEqual(new Set([evran]))
    expect(
      inheritedThreads(
        [fromParty],
        memberships,
        people.map((p) => ({ ...p, kind: 'person' as const })),
      ),
    ).toEqual([])
  })

  it('lists members in an episode and the main faction first', () => {
    expect(membersAt(memberships, party, 8)).toHaveLength(6)
    expect(
      membersAt(memberships, party, 9)
        .map((m) => m.person_id)
        .sort(),
    ).toEqual([ids.mauro, ids.serrano, ids.vakkrak, ids.bio, ids.lilia, ids.vera].sort())
    const second = { ...memberships[0]!, id: id(), faction_id: id(), main: false, from_episode: 2 }
    expect(factionsOf([second, memberships[0]!], ids.leovigildo).map((m) => m.main)).toEqual([
      true,
      false,
    ])
  })
})
