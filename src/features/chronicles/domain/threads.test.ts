import { describe, expect, it } from 'vitest'
import type { Person } from './chronicle'
import {
  changedByOthers,
  freeSpotIn,
  freeSpotNear,
  grid,
  inZone,
  milestoneAt,
  personMatches,
  playerMap,
  plotsAt,
  plotZone,
  threadMoment,
  threadsOf,
  zoneAt,
  zoneBundles,
  type Plot,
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
  kind: 'person',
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
    const seen = playerMap(map, {
      dm: true,
      revision: 1,
      shelf: null,
      episodes: [],
      people: [gobta, celia],
      memberships: [],
    })
    expect(seen.dm).toBe(false)
    expect(seen.threads.map((t) => t.id)).toEqual([open.id])
    expect(seen.positions.map((p) => p.person_id)).toEqual([celia.id])
    expect(seen.plots[0]!.people).toEqual([celia.id])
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

describe('freeSpotIn', () => {
  it('stays inside the zone and avoids who is already there', () => {
    const zone = { x: 0, y: 0, width: 600, height: 400 }
    const first = freeSpotIn(zone, [])
    const second = freeSpotIn(zone, [first])
    for (const spot of [first, second]) expect(inZone(zone, spot)).toBe(true)
    expect(second).not.toEqual(first)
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

describe('zones from far away', () => {
  const big = { id: 'big', x: 0, y: 0, width: 1000, height: 1000 }
  const small = { id: 'small', x: 100, y: 100, width: 200, height: 200 }
  const other = { id: 'other', x: 2000, y: 0, width: 400, height: 400 }

  it('places a point in the smallest zone that holds it', () => {
    expect(zoneAt([big, small], { x: 150, y: 150 })?.id).toBe('small')
    expect(zoneAt([big, small], { x: 600, y: 600 })?.id).toBe('big')
    expect(zoneAt([big, small], { x: 5000, y: 5000 })).toBeNull()
  })

  it('bundles the threads between two zones, either way round, and leaves the rest out', () => {
    const where: Record<string, string | null> = { a: 'big', b: 'big', c: 'other', d: null }
    const zoneOf = (personId: string) => where[personId] ?? null
    const bundles = zoneBundles(
      [
        { from_person: 'a', to_person: 'c' },
        { from_person: 'c', to_person: 'b' },
        { from_person: 'a', to_person: 'b' },
        { from_person: 'a', to_person: 'd' },
      ],
      zoneOf,
    )
    expect(bundles).toEqual([{ from: 'big', to: 'other', count: 2 }])
  })

  it('puts a plot where most of its people stand, else where its card is', () => {
    const where: Record<string, string> = { a: 'big', b: 'other', c: 'other' }
    const zoneOf = (personId: string) => where[personId] ?? null
    const zones = [big, small, other]
    expect(plotZone({ people: ['a', 'b', 'c'], x: 0, y: 0 }, zoneOf, zones)).toBe('other')
    expect(plotZone({ people: [], x: 150, y: 150 }, zoneOf, zones)).toBe('small')
    expect(plotZone({ people: [], x: -50, y: -50 }, zoneOf, zones)).toBeNull()
  })
})

describe('plots at an episode', () => {
  const plot = (body: string, from: number, closed: number | null): Plot => ({
    id: id(),
    body,
    people: [],
    from_episode: from,
    closed_episode: closed,
    x: 0,
    y: 0,
    dm_only: false,
    revision: 1,
    updated_at: '2026-12-03T10:00:00Z',
    updated_by: null,
  })

  it('lists open plots newest first, then closed ones, and hides later ones', () => {
    const list = plotsAt(
      [plot('old', 1, null), plot('closed', 4, 5), plot('new', 6, null), plot('later', 9, null)],
      7,
    )
    expect(list.map((p) => p.body)).toEqual(['new', 'old', 'closed'])
  })

  it('reads a plot closed after the episode as still open', () => {
    expect(plotsAt([plot('a', 1, 8), plot('b', 2, null)], 7).map((p) => p.body)).toEqual(['b', 'a'])
  })
})
