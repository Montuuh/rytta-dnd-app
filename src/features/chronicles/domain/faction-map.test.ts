import { describe, expect, it } from 'vitest'
import type { Membership, Person } from './chronicle'
import { dimmedMembers, factionFrames, foldThreads, memberState } from './faction-map'
import type { Thread, Zone } from './threads'

let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const entry = (name: string, kind: 'person' | 'faction' = 'person'): Person => ({
  id: id(),
  name,
  kind,
  aliases: [],
  role: '',
  description: '',
  faction: '',
  place: '',
  played_by: '',
  shape: 'circle',
  size: 2,
  first_episode: null,
  dm_only: false,
  archived: false,
  revision: 1,
  updated_at: '2026-12-17T00:00:00Z',
  updated_by: null,
  note: null,
  portrait: null,
  facts: [],
})
const member = (
  person: string,
  faction: string,
  from: number,
  until: number | null = null,
): Membership => ({
  id: id(),
  person_id: person,
  faction_id: faction,
  from_episode: from,
  until_episode: until,
  main: true,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-17T00:00:00Z',
  updated_by: null,
})
const thread = (from: string, to: string, kind = 'k1'): Thread => ({
  id: id(),
  from_person: from,
  to_person: to,
  kind_id: kind,
  motive: '',
  certainty: 'confirmed',
  from_episode: 1,
  until_episode: null,
  picture: null,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-17T00:00:00Z',
  updated_by: null,
})

const party = entry('El grupo', 'faction')
const crew = entry('Nuestra tripulación', 'faction')
const [leo, bio, lilia, john] = [entry('Leovigildo'), entry('Bío'), entry('Lilia'), entry('John')]
const evran = entry('Evran')
const memberships = [
  member(leo.id, party.id, 1, 9),
  member(bio.id, party.id, 6),
  member(lilia.id, party.id, 9),
  member(john.id, crew.id, 9),
]
const zone: Zone = {
  id: id(),
  name: 'el grupo',
  colour: '#9fd0a8',
  x: -1037,
  y: -72,
  width: 896,
  height: 472,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-17T00:00:00Z',
  updated_by: null,
}
const spots = new Map([
  [leo.id, { x: -867, y: 128 }],
  [bio.id, { x: -443, y: 128 }],
  [lilia.id, { x: -549, y: 256 }],
  [john.id, { x: 100, y: 100 }],
])
const frames = (episode: number) =>
  factionFrames({
    people: [party, crew, leo, bio, lilia, john, evran],
    memberships,
    zones: [zone],
    spots,
    episode,
    nodeWidth: 132,
    markOf: () => 58,
  })

describe('factions on the map (RYT-239)', () => {
  it('uses the zone named like the faction as its frame, banner on its top edge', () => {
    const grupo = frames(9).find((f) => f.faction.id === party.id)!
    expect(grupo).toMatchObject({ zoneId: zone.id, box: null, colour: '#9fd0a8' })
    expect(grupo.banner).toEqual({ x: -1037 + 448, y: -72 })
  })

  it('frames the members in the episode when no zone has the name', () => {
    const tripulacion = frames(9).find((f) => f.faction.id === crew.id)!
    expect(tripulacion.zoneId).toBeNull()
    expect(tripulacion.box).toEqual({ x: 44, y: 44, width: 132 + 112, height: 58 + 40 + 112 })
    expect(tripulacion.banner).toEqual({ x: 44 + 122, y: 44 })
    // Before John joins, the frame still stands around where he will be.
    expect(frames(3).find((f) => f.faction.id === crew.id)!.members[0]!.at).toEqual({
      state: 'later',
      from: 9,
    })
  })

  it('says who is in, who left and who joins later', () => {
    expect(memberState([memberships[0]!], 8)).toEqual({ state: 'in' })
    expect(memberState([memberships[0]!], 9)).toEqual({ state: 'left', until: 9 })
    expect(memberState([memberships[2]!], 6)).toEqual({ state: 'later', from: 9 })
    expect(memberState([], 6)).toBeNull()
  })

  it('dims former and future members standing in the frame', () => {
    const grupo = frames(9).find((f) => f.faction.id === party.id)!
    const centre = (personId: string) => {
      const at = spots.get(personId)!
      return { x: at.x + 66, y: at.y + 29 }
    }
    expect([...dimmedMembers(grupo, [zone], centre)]).toEqual([
      [leo.id, { state: 'left', until: 9 }],
    ])
    expect([
      ...dimmedMembers(
        frames(6).find((f) => f.faction.id === party.id)!,
        [zone],
        centre,
      ),
    ]).toEqual([[lilia.id, { state: 'later', from: 9 }]])
  })

  it('folds a faction: inner threads go, outer ones merge per other end and kind', () => {
    const inner = thread(leo.id, bio.id)
    const a = thread(evran.id, leo.id, 'pay')
    const b = thread(bio.id, evran.id, 'pay')
    const c = thread(evran.id, lilia.id, 'trust')
    const toFaction = thread(evran.id, party.id, 'pay')
    const elsewhere = thread(evran.id, john.id)
    const folded = foldThreads(
      [inner, a, b, c, toFaction, elsewhere],
      party.id,
      new Set([leo.id, bio.id, lilia.id]),
    )
    expect(folded.kept.map((t) => t.id)).toEqual([toFaction.id, elsewhere.id])
    expect(folded.merged.map((m) => [m.other, m.kindId, m.threads.length])).toEqual([
      [evran.id, 'pay', 2],
      [evran.id, 'trust', 1],
    ])
  })
})
