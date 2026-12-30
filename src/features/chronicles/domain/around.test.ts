import { describe, expect, it } from 'vitest'
import {
  byHome,
  castOfCharacter,
  newsAt,
  partyFaction,
  partyPeople,
  plotsByReach,
  splitColumns,
  tiesAround,
} from './around'
import type { Membership, Person } from './chronicle'
import { homesAt } from './faction-map'
import { inheritedThreads } from './factions'
import type { Plot, Thread, ThreadKind } from './threads'

const person = (id: string, extra: Partial<Person> = {}) =>
  ({
    id,
    name: id,
    kind: 'person',
    aliases: [],
    played_by: '',
    first_episode: null,
    archived: false,
    ...extra,
  }) as unknown as Person
const faction = (id: string) => person(id, { kind: 'faction' })
const member = (person_id: string, faction_id: string, from = 1, until: number | null = null) =>
  ({
    id: `${person_id}-${faction_id}`,
    person_id,
    faction_id,
    from_episode: from,
    until_episode: until,
    main: true,
  }) as Membership
const thread = (id: string, from: string, to: string, extra: Partial<Thread> = {}) =>
  ({
    id,
    from_person: from,
    to_person: to,
    kind_id: 'ally',
    from_episode: 1,
    until_episode: null,
    ...extra,
  }) as Thread
const plot = (id: string, people: string[], from = 1) =>
  ({ id, people, from_episode: from, closed_episode: null }) as unknown as Plot
const kinds = [{ id: 'ally' }, { id: 'foe' }] as ThreadKind[]
const byId = (people: Person[]) => new Map(people.map((p) => [p.id, p]))

describe('tiesAround', () => {
  const people = [person('ana'), person('bo'), person('cai'), person('dun'), faction('crew')]
  const members = [member('ana', 'crew', 3)]

  it('groups by kind in the order of the kinds, with what comes through a faction', () => {
    const threads = [
      thread('1', 'cai', 'ana', { kind_id: 'foe' }),
      thread('2', 'ana', 'bo'),
      thread('3', 'dun', 'crew'),
    ]
    const inherited = inheritedThreads(threads, members, people)
    const groups = tiesAround('ana', threads, inherited, kinds, byId(people), 3)
    expect(groups.map((g) => [g.kind.id, g.ties.map((x) => [x.other, x.out, x.via])])).toEqual([
      [
        'ally',
        [
          ['bo', true, null],
          ['dun', false, 'crew'],
        ],
      ],
      ['foe', [['cai', false, null]]],
    ])
    // Before joining, nothing comes through the faction.
    expect(
      tiesAround('ana', threads, inherited, kinds, byId(people), 2).flatMap((g) => g.ties),
    ).toHaveLength(2)
  })

  it('puts what ended last and leaves out what is still to come or tied to nobody in sight', () => {
    const threads = [
      thread('1', 'ana', 'bo', { until_episode: 2 }),
      thread('2', 'ana', 'cai'),
      thread('3', 'ana', 'dun', { from_episode: 9 }),
      thread('4', 'ana', 'gone'),
    ]
    const [group] = tiesAround('ana', threads, [], kinds, byId(people), 3)
    expect(group!.ties.map((x) => [x.other, x.ended])).toEqual([
      ['cai', false],
      ['bo', true],
    ])
  })
})

describe('splitColumns', () => {
  const group = (key: string, n: number) => ({ key, ties: Array.from({ length: n }, (_, i) => i) })
  const sizes = (columns: [ReturnType<typeof group>[], ReturnType<typeof group>[]]) =>
    columns.map((column) => column.map((g) => `${g.key}${g.ties.length}`))

  it('keeps two columns of about the same height, in order', () => {
    expect(
      sizes(splitColumns([group('a', 1), group('b', 6), group('c', 1), group('d', 3)])),
    ).toEqual([
      ['a1', 'b6'],
      ['c1', 'd3'],
    ])
    expect(sizes(splitColumns([group('a', 2), group('b', 2)]))).toEqual([['a2'], ['b2']])
  })

  it('splits a single kind and leaves a single person alone', () => {
    expect(sizes(splitColumns([group('a', 6)]))).toEqual([['a3'], ['a3']])
    expect(sizes(splitColumns([group('a', 1)]))).toEqual([['a1'], []])
    expect(splitColumns([])).toEqual([[], []])
  })

  it('never loses anyone, whatever the sizes', () => {
    for (let a = 1; a < 9; a++)
      for (let b = 1; b < 9; b++)
        for (let c = 1; c < 5; c++) {
          const [left, right] = splitColumns([group('a', a), group('b', b), group('c', c)])
          const count = [...left, ...right].reduce((sum, g) => sum + g.ties.length, 0)
          expect(count).toBe(a + b + c)
          expect(left.length).toBeGreaterThan(0)
        }
  })
})

describe('newsAt', () => {
  it('names what starts at the episode, and nothing at the first one', () => {
    const threads = [thread('1', 'a', 'b'), thread('2', 'a', 'b', { from_episode: 2 })]
    const people = [
      person('a', { first_episode: 2 }),
      { ...faction('crew'), first_episode: 2 },
      person('b', { first_episode: 1 }),
    ]
    const news = newsAt(2, 1, threads, people, [plot('p', [], 2)])
    expect([[...news.threads], [...news.people], [...news.plots]]).toEqual([['2'], ['a'], ['p']])
    expect(newsAt(1, 1, threads, people, []).threads.size).toBe(0)
  })
})

describe('the party', () => {
  const people = [
    person('vak', { played_by: 'Mon' }),
    person('leo', { played_by: 'Dani' }),
    person('guide'),
    person('king'),
    faction('party'),
    faction('court'),
  ]
  const members = [
    member('vak', 'party'),
    member('leo', 'party', 1, 9),
    member('guide', 'party'),
    member('king', 'court'),
  ]

  it('is the faction most played characters are in, with whoever travels in it', () => {
    expect(partyFaction(people, members, 3)?.id).toBe('party')
    expect(partyFaction([person('x')], [], 3)).toBeNull()
    expect([...partyPeople(people, members, 9)].sort()).toEqual(['guide', 'leo', 'party', 'vak'])
  })

  it('sorts the loose ends by whom they touch', () => {
    const reach = plotsByReach(
      [plot('1', ['king']), plot('2', []), plot('3', ['king', 'vak'])],
      partyPeople(people, members, 9),
    )
    expect(reach.party.map((p) => p.id)).toEqual(['3'])
    expect(reach.world.map((p) => p.id)).toEqual(['1'])
    expect(reach.nobody.map((p) => p.id)).toEqual(['2'])
  })

  it('lists each person once, under the faction whose frame they stand in, the party first', () => {
    const homes = homesAt(people, members, 9)
    const groups = byHome(people, byId(people), homes, 'party')
    expect(groups.map((g) => [g.faction?.id ?? null, g.people.map((p) => p.id)])).toEqual([
      ['party', ['vak', 'leo', 'guide']],
      ['court', ['king']],
    ])
    expect(homes.get('leo')!.at).toEqual({ state: 'left', until: 9 })
    const alone = byHome([...people, person('loner')], byId(people), homes, 'party')
    expect(alone.at(-1)).toEqual({ faction: null, people: [person('loner')] })
  })
})

describe('castOfCharacter', () => {
  it('finds the entry by name or alias, the one somebody plays first', () => {
    const people = [
      person('1', { name: 'Vera' }),
      person('2', { name: 'Vera Sinhierro', aliases: ['véra'], played_by: 'Dani' }),
    ]
    expect(castOfCharacter(people, 'VERA')?.id).toBe('2')
    expect(castOfCharacter(people, 'Nobody')).toBeNull()
    expect(castOfCharacter(people, null)).toBeNull()
  })
})
