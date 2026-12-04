import { describe, expect, it } from 'vitest'
import type { Person } from './chronicle'
import { forceLayout } from './force-layout'
import {
  changedByOthers,
  freeSpotNear,
  grid,
  groupedLayout,
  inZone,
  milestoneAt,
  personMatches,
  playerMap,
  threadMoment,
  threadsOf,
  type Thread,
  type ThreadMap,
} from './threads'

let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const me = { id: id(), name: 'pina' }
const raul = { id: id(), name: 'Raúl' }
const person = (over: Partial<Person>): Person => ({
  id: id(),
  name: 'Celia',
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
  updated_at: '2026-12-03T10:00:00Z',
  updated_by: null,
  note: null,
  facts: [],
  portrait: null,
  ...over,
})
const thread = (over: Partial<Thread>): Thread => ({
  id: id(),
  from_person: id(),
  to_person: id(),
  kind_id: id(),
  motive: '',
  certainty: 'confirmed',
  from_episode: 1,
  until_episode: null,
  picture: null,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-03T10:00:00Z',
  updated_by: me,
  ...over,
})
const emptyMap = (over: Partial<ThreadMap> = {}): ThreadMap => ({
  dm: true,
  revision: 1,
  kinds: [],
  threads: [],
  stickies: [],
  zones: [],
  plots: [],
  positions: [],
  ...over,
})

describe('threadMoment', () => {
  it('hides a thread before it starts and ends it at its until episode', () => {
    const t = thread({ from_episode: 2, until_episode: 9 })
    expect([1, 2, 8, 9, 10].map((ep) => threadMoment(t, ep))).toEqual([
      'later',
      'active',
      'active',
      'ended',
      'ended',
    ])
  })
})

describe('threadsOf', () => {
  it('lists a person’s drawn threads first, then ended, then later ones', () => {
    const celia = id()
    const later = thread({ from_person: celia, from_episode: 8 })
    const ended = thread({ to_person: celia, from_episode: 1, until_episode: 3 })
    const active = thread({ from_person: celia, from_episode: 2 })
    const other = thread({})
    const map = emptyMap({ threads: [later, ended, active, other] })
    expect(threadsOf(map, celia, 5).map((t) => t.id)).toEqual([active.id, ended.id, later.id])
  })
})

describe('playerMap', () => {
  it('drops DM-only threads and everything that names a DM-only person', () => {
    const gobta = person({ name: 'Gobta', dm_only: true })
    const celia = person({ name: 'Celia' })
    const hiddenThread = thread({ from_person: gobta.id, to_person: celia.id })
    const secret = thread({ from_person: celia.id, dm_only: true })
    const open = thread({ from_person: celia.id })
    const map = emptyMap({
      threads: [hiddenThread, secret, open],
      positions: [
        { person_id: gobta.id, x: 0, y: 0, revision: 1, updated_at: '', updated_by: null },
        { person_id: celia.id, x: 0, y: 0, revision: 1, updated_at: '', updated_by: null },
      ],
      plots: [
        {
          id: id(),
          body: 'Who?',
          people: [gobta.id, celia.id],
          from_episode: 1,
          closed_episode: null,
          x: 0,
          y: 0,
          dm_only: false,
          revision: 1,
          updated_at: '',
          updated_by: null,
        },
      ],
    })
    const seen = playerMap(map, { dm: true, revision: 1, episodes: [], people: [gobta, celia] })
    expect(seen.dm).toBe(false)
    expect(seen.threads.map((t) => t.id)).toEqual([open.id])
    expect(seen.positions.map((p) => p.person_id)).toEqual([celia.id])
    expect(seen.plots[0]!.people).toEqual([celia.id])
  })
})

describe('groupedLayout', () => {
  it('groups people by place, sorted by name, staggered, with people without a place last', () => {
    const vera = person({ name: 'Vera', place: '' })
    const andy = person({ name: 'Andy', place: 'Eryndor' })
    const celia = person({ name: 'Celia', place: 'Eryndor' })
    const rob = person({ name: 'R0B3R', place: 'Aldmere' })
    const spots = groupedLayout([vera, celia, rob, andy], 'place')
    // Aldmere first, then Eryndor (Andy before Celia), then the people without a place.
    expect(spots.get(rob.id)).toEqual({ x: 0, y: 0 })
    const eryndor = grid.column + grid.groupGap
    expect(spots.get(andy.id)).toEqual({ x: eryndor, y: 0 })
    expect(spots.get(celia.id)).toEqual({ x: eryndor + grid.column, y: grid.row / 2 })
    expect(spots.get(vera.id)!.x).toBeGreaterThan(eryndor + grid.column)
  })
  it('starts from the origin it is given', () => {
    const celia = person({})
    expect(groupedLayout([celia], 'faction', { x: 40, y: -20 }).get(celia.id)).toEqual({
      x: 40,
      y: -20,
    })
  })
})

describe('freeSpotNear', () => {
  it('finds a spot beside a partner that nobody uses', () => {
    const taken = [
      { x: 0, y: 0 },
      { x: grid.column, y: 0 },
    ]
    const spot = freeSpotNear({ x: 0, y: 0 }, taken)
    for (const t of taken)
      expect(
        Math.abs(t.x - spot.x) > grid.column * 0.6 || Math.abs(t.y - spot.y) > grid.column * 0.5,
      ).toBe(true)
  })
})

describe('forceLayout', () => {
  it('is deterministic and keeps everyone apart', () => {
    const ids = [id(), id(), id(), id()]
    const links = [
      { from: ids[0]!, to: ids[1]! },
      { from: ids[1]!, to: ids[2]! },
    ]
    const start = new Map(ids.map((x, i) => [x, { x: i * 10, y: 0 }]))
    const first = forceLayout(ids, links, start)
    expect(forceLayout(ids, links, start)).toEqual(first)
    const spots = ids.map((x) => first.get(x)!)
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++)
        expect(Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.y - spots[j]!.y)).toBeGreaterThan(60)
  })
})

describe('inZone and personMatches', () => {
  it('tells whether a point is inside a zone', () => {
    const zone = { x: 0, y: 0, width: 100, height: 50 }
    expect(inZone(zone, { x: 100, y: 50 })).toBe(true)
    expect(inZone(zone, { x: 101, y: 10 })).toBe(false)
  })
  it('matches a name or an alias, accents ignored', () => {
    const celia = person({ name: 'Célia', aliases: ['Isolde'] })
    expect(personMatches(celia, 'celi')).toBe(true)
    expect(personMatches(celia, 'isol')).toBe(true)
    expect(personMatches(celia, 'vera')).toBe(false)
  })
})

describe('milestoneAt', () => {
  it('takes the latest milestone reached by the episode', () => {
    const fact = (body: string, from_episode: number) => ({
      id: id(),
      person_id: id(),
      kind: 'milestone' as const,
      status: null,
      body,
      certainty: 'confirmed' as const,
      from_episode,
      until_episode: null,
      dm_only: false,
      revision: 1,
      updated_at: '',
      updated_by: null,
    })
    const celia = person({ facts: [fact('Crowned', 2), fact('Exiled', 7)] })
    expect(milestoneAt(celia, 1)).toBeNull()
    expect(milestoneAt(celia, 5)?.body).toBe('Crowned')
    expect(milestoneAt(celia, 7)?.body).toBe('Exiled')
  })
})

describe('changedByOthers', () => {
  it('names what another member changed and skips the viewer’s own writes', () => {
    const mine = thread({ updated_by: me })
    const theirs = thread({ updated_by: raul })
    const before = emptyMap({ threads: [mine, theirs] })
    const after = emptyMap({
      threads: [
        { ...mine, updated_at: '2026-12-03T11:00:00Z' },
        { ...theirs, updated_at: '2026-12-03T11:00:00Z' },
      ],
      positions: [
        {
          person_id: id(),
          x: 1,
          y: 2,
          revision: 1,
          updated_at: '2026-12-03T11:00:00Z',
          updated_by: raul,
        },
      ],
    })
    const changed = changedByOthers(before, after, me.id)
    expect([...changed.values()]).toEqual(['Raúl', 'Raúl'])
    expect(changed.has(theirs.id)).toBe(true)
    expect(changed.has(mine.id)).toBe(false)
  })
  it('reports nothing when nothing changed', () => {
    const map = emptyMap({ threads: [thread({ updated_by: raul })] })
    expect(changedByOthers(map, map, me.id).size).toBe(0)
  })
})
