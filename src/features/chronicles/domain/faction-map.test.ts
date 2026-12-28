import { describe, expect, it } from 'vitest'
import type { Membership, Person } from './chronicle'
import {
  clearSpot,
  factionColours,
  factionFrames,
  foldThreads,
  framesCross,
  homesAt,
  looseArea,
  memberState,
  type Area,
} from './faction-map'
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
const everyone = [party, crew, leo, bio, lilia, john, evran]
const frames = (episode: number, at = spots) =>
  factionFrames({
    people: everyone,
    memberships,
    homes: homesAt(everyone, memberships, episode),
    colours: factionColours([party, crew], [zone]),
    spots: at,
    episode,
    nodeWidth: 132,
    markOf: () => 58,
  })

describe('factions on the map (RYT-239)', () => {
  it('frames the people whose home it is, banner on its top edge, whatever zones were drawn', () => {
    const grupo = frames(9).find((f) => f.faction.id === party.id)!
    // The colour the table gave its zone stays.
    expect(grupo.colour).toBe('#9fd0a8')
    expect(grupo.area).toMatchObject({
      name: 'El grupo',
      empty: false,
      x: -867 - 64,
      y: 128 - 72,
      width: 867 - 443 + 132 + 128,
      height: 128 + 58 + 68 + 72,
    })
    expect(grupo.banner).toEqual({ x: grupo.area!.x + grupo.area!.width / 2, y: 56 })
    // Nobody has joined the crew yet: it waits for its episode.
    const crewThen = frames(3).find((f) => f.faction.id === crew.id)!
    expect(crewThen.area).toBeNull()
    expect(crewThen.banner).toBeNull()
    expect(crewThen.members[0]!.at).toEqual({ state: 'later', from: 9 })
  })

  it('keeps a faction nobody stands in at its own spot, and one of guests over them', () => {
    const own = frames(9, new Map([[crew.id, { x: 0, y: 0 }]])).find(
      (f) => f.faction.id === crew.id,
    )!
    expect(own.area).toMatchObject({ empty: true, x: 66 - 132, y: 0 })
    const both = [...memberships, { ...member(bio.id, crew.id, 6), main: false }]
    const guests = factionFrames({
      people: everyone,
      memberships: both,
      homes: homesAt(everyone, both, 9),
      colours: new Map(),
      spots: new Map([[bio.id, { x: 0, y: 0 }]]),
      episode: 9,
      nodeWidth: 132,
      markOf: () => 58,
    }).find((f) => f.faction.id === crew.id)!
    expect(guests.area).toBeNull()
    expect(guests.banner).toEqual({ x: 66, y: -72 })
  })

  it('gives everyone one home: where they are, else where they were, else where they will be', () => {
    const homes = homesAt(everyone, [...memberships, member(leo.id, crew.id, 12)], 9)
    expect(homes.get(leo.id)).toEqual({ faction: party.id, at: { state: 'left', until: 9 } })
    expect(homes.get(john.id)).toEqual({ faction: crew.id, at: { state: 'in' } })
    expect(homes.has(evran.id)).toBe(false)
    const later = homesAt(everyone, memberships, 6)
    expect(later.get(lilia.id)).toEqual({ faction: party.id, at: { state: 'later', from: 9 } })
    // A faction nobody has joined is nobody's home yet, except for Rearrange.
    expect(later.has(john.id)).toBe(false)
    expect(homesAt(everyone, memberships, 6, true).get(john.id)!.faction).toBe(crew.id)
    // The main one wins among those that hold them.
    const main = homesAt(
      everyone,
      [{ ...member(bio.id, party.id, 1), main: false }, member(bio.id, crew.id, 5)],
      6,
    )
    expect(main.get(bio.id)!.faction).toBe(crew.id)
  })

  it('says who is in, who left and who joins later', () => {
    expect(memberState([memberships[0]!], 8)).toEqual({ state: 'in' })
    expect(memberState([memberships[0]!], 9)).toEqual({ state: 'left', until: 9 })
    expect(memberState([memberships[2]!], 6)).toEqual({ state: 'later', from: 9 })
    expect(memberState([], 6)).toBeNull()
  })

  it('gives each faction a colour of its own while there are colours', () => {
    const many = Array.from({ length: 9 }, (_, i) => entry(`F${i}`, 'faction'))
    expect(new Set(factionColours(many, []).values()).size).toBe(9)
    // The same whatever order they come in; a zone's colour goes first.
    expect(factionColours(many.slice().reverse(), [])).toEqual(factionColours(many, []))
    const drawn = factionColours([party, ...many], [zone])
    expect(drawn.get(party.id)).toBe('#9fd0a8')
    expect([...drawn].filter(([, colour]) => colour === '#9fd0a8')).toHaveLength(1)
  })

  it('says when frames cross, and finds a clear place for whoever is in none', () => {
    const area = (id: string, x: number, y: number, empty = false): Area => ({
      id: `area-${id}`,
      faction: id,
      name: id,
      colour: '#000000',
      empty,
      x,
      y,
      width: 300,
      height: 200,
    })
    const homes = homesAt(everyone, memberships, 9)
    const apart = [area('a', 0, 0), area('b', 400, 0)]
    expect(framesCross(apart, [], homes)).toBe(false)
    expect(framesCross([area('a', 0, 0), area('b', 200, 100)], [], homes)).toBe(true)
    expect(framesCross([area('a', 0, 0), area('b', 200, 100, true)], [], homes)).toBe(false)
    // Evran, in no faction, stands in somebody's frame.
    expect(framesCross(apart, [{ id: evran.id, at: { x: 50, y: 50 } }], homes)).toBe(true)
    expect(framesCross(apart, [{ id: evran.id, at: { x: 350, y: 50 } }], homes)).toBe(false)
    const loose = looseArea([{ x: 350, y: 300 }], apart, 'Sin facción')!
    expect(loose).toMatchObject({ faction: null, name: 'Sin facción' })
    for (const box of apart)
      expect(
        loose.x < box.x + box.width &&
          box.x < loose.x + loose.width &&
          loose.y < box.y + box.height &&
          box.y < loose.y + loose.height,
      ).toBe(false)
    const spot = clearSpot({ x: 100, y: 100 }, { width: 264, height: 150 }, apart, [])
    expect(framesCross([...apart, area('new', spot.x, spot.y)], [], homes)).toBe(false)
    expect(looseArea([], apart, '')).toBeNull()
    expect(looseArea([{ x: 0, y: 0 }], [], '')).toBeNull()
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
