import { describe, expect, it } from 'vitest'
import {
  chronicleError,
  episodeInUse,
  episodeNamed,
  factionSlot,
  groupCast,
  groupNames,
  snapGroup,
  initials,
  monograms,
  latestEpisode,
  matchPerson,
  parseAliases,
  playerHistory,
  playerView,
  statusAt,
  type Chronicle,
  type Fact,
  type Person,
  type Revision,
} from './chronicle'

let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const fact = (over: Partial<Fact>): Fact => ({
  id: id(),
  person_id: id(),
  kind: 'status',
  status: 'alive',
  body: '',
  certainty: 'confirmed',
  from_episode: 1,
  until_episode: null,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-03T10:00:00Z',
  updated_by: null,
  ...over,
})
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

describe('statusAt', () => {
  it('shows a status valid from episode 4 until 7 at episodes 4 to 6 only', () => {
    const p = person({ facts: [fact({ status: 'missing', from_episode: 4, until_episode: 7 })] })
    expect([3, 4, 5, 6, 7].map((ep) => statusAt(p, ep)?.status ?? null)).toEqual([
      null,
      'missing',
      'missing',
      'missing',
      null,
    ])
  })
  it('prefers the latest-starting status that still holds', () => {
    const p = person({
      facts: [
        fact({ status: 'alive', from_episode: 1 }),
        fact({ status: 'dead', from_episode: 9 }),
        fact({ kind: 'milestone', status: null, body: 'Dies', from_episode: 9 }),
      ],
    })
    expect(statusAt(p, 8)?.status).toBe('alive')
    expect(statusAt(p, 9)?.status).toBe('dead')
  })
})

describe('the cast list', () => {
  it('finds people by name, role or alias, ignoring accents', () => {
    const celia = person({ name: 'Celia', aliases: ['Isolde'], role: 'Bruja' })
    expect(matchPerson(celia, 'isol')).toEqual({ alias: 'Isolde' })
    expect(matchPerson(celia, 'BRUJA')).toEqual({})
    expect(matchPerson(person({ name: 'Bío' }), 'bio')).toEqual({})
    expect(matchPerson(celia, 'andy')).toBeNull()
  })
  it('groups by place with the unplaced last', () => {
    const groups = groupCast(
      [
        person({ name: 'Vera', place: 'El mar' }),
        person({ name: 'Mara', place: '' }),
        person({ name: 'Bío', place: 'Bosque' }),
        person({ name: 'Andy', place: 'El mar' }),
      ],
      'place',
      'No place',
    )
    expect(groups.map((g) => [g.label, g.people.map((p) => p.name)])).toEqual([
      ['Bosque', ['Bío']],
      ['El mar', ['Andy', 'Vera']],
      ['No place', ['Mara']],
    ])
  })
  it('reaches the last episode any fact names', () => {
    const chronicle: Chronicle = {
      dm: false,
      revision: 0,
      shelf: null,
      memberships: [],
      episodes: [],
      people: [person({ facts: [fact({ from_episode: 4, until_episode: 7 })] })],
    }
    expect(latestEpisode(chronicle)).toBe(7)
    expect(latestEpisode({ ...chronicle, people: [] })).toBe(1)
  })
})

describe('what a Player receives', () => {
  it('drops DM-only people, facts and the note', () => {
    const chronicle: Chronicle = {
      dm: true,
      revision: 0,
      shelf: null,
      memberships: [],
      episodes: [],
      people: [
        person({ name: 'Gobta', dm_only: true }),
        person({
          name: 'Celia',
          note: 'Celia is Isolde',
          facts: [fact({ dm_only: true }), fact({ status: 'dead' })],
        }),
      ],
    }
    const view = playerView(chronicle)
    expect(view.dm).toBe(false)
    expect(view.people.map((p) => p.name)).toEqual(['Celia'])
    expect(view.people[0]!.note).toBeNull()
    expect(view.people[0]!.facts.map((f) => f.status)).toEqual(['dead'])
  })

  it('drops hidden memberships and those naming a hidden person or faction (RYT-238)', () => {
    const gobta = person({ name: 'Gobta', dm_only: true })
    const celia = person({ name: 'Celia' })
    const court = person({ name: 'Court', kind: 'faction' })
    const membership = (person_id: string, faction_id: string, dm_only = false) => ({
      id: id(),
      person_id,
      faction_id,
      from_episode: 1,
      until_episode: null,
      main: true,
      dm_only,
      revision: 1,
      updated_at: '2026-12-03T10:00:00Z',
      updated_by: null,
    })
    const shown = membership(celia.id, court.id)
    const view = playerView({
      dm: true,
      revision: 0,
      shelf: null,
      episodes: [],
      people: [gobta, celia, court],
      memberships: [shown, membership(gobta.id, court.id), membership(celia.id, court.id, true)],
    })
    expect(view.memberships).toEqual([shown])
  })

  it('drops DM-only and note revisions from the history', () => {
    const revision = (over: Partial<Revision>): Revision => ({
      id: ++n,
      kind: 'fact',
      element_id: id(),
      action: 'update',
      snapshot: {},
      author: null,
      at: '2026-12-03T10:00:00Z',
      dm_only: false,
      ...over,
    })
    const kept = revision({})
    expect(
      playerHistory([kept, revision({ dm_only: true }), revision({ kind: 'note', dm_only: true })]),
    ).toEqual([kept])
  })
})

describe('small helpers', () => {
  it('makes monograms, stable faction slots and clean aliases', () => {
    expect(initials('El Leviatán')).toBe('LE')
    expect(initials('Vera Sinhierro')).toBe('VS')
    expect(initials('El capitán del barco')).toBe('CB')
    expect(initials('Mercenarios del círculo y la estrella')).toBe('MC')
    expect(initials('Bío')).toBe('BÍ')
    expect(factionSlot('Eryndor')).toBe(factionSlot(' eryndor '))
    expect(factionSlot('')).toBe(6)
    expect(parseAliases(' Isolde, isolde , La Reina,')).toEqual(['Isolde', 'La Reina'])
    expect(chronicleError('Stale revision')).toBe('stale')
    expect(chronicleError('Unavailable')).toBe('gone')
    expect(chronicleError('Episode in use')).toBe('inUse')
    expect(chronicleError('Episode taken')).toBe('episodeTaken')
    expect(chronicleError('Pen taken')).toBe('pen')
  })
})

describe('editing in place', () => {
  it('suggests places in use, the most shared first, without blanks', () => {
    const people = [
      person({ place: 'Orvannis' }),
      person({ place: ' Velmora ' }),
      person({ place: 'Velmora' }),
      person({ place: '' }),
      person({ place: 'Aldea' }),
      person({ place: 'velmóra' }),
    ]
    expect(groupNames(people, 'place')).toEqual([
      { name: 'Velmora', count: 3, spellings: ['Velmora', 'velmóra'] },
      { name: 'Aldea', count: 1, spellings: ['Aldea'] },
      { name: 'Orvannis', count: 1, spellings: ['Orvannis'] },
    ])
    expect(snapGroup(' VELMORA ', groupNames(people, 'place'))).toBe('Velmora')
    expect(snapGroup('Eryndor', groupNames(people, 'place'))).toBe('Eryndor')
    expect(groupNames(people, 'faction')).toEqual([])
  })
  it('keeps an episode a fact still names', () => {
    const chronicle: Chronicle = {
      dm: true,
      revision: 0,
      shelf: null,
      memberships: [],
      episodes: [],
      people: [
        person({ facts: [fact({ from_episode: 3, until_episode: 5 })] }),
        person({ first_episode: 8 }),
      ],
    }
    expect(episodeNamed(chronicle, 3)).toBe(true)
    expect(episodeNamed(chronicle, 5)).toBe(true)
    expect(episodeNamed(chronicle, 8)).toBe(true)
    expect(episodeNamed(chronicle, 4)).toBe(false)
  })
  it('keeps an episode the Book, the album or the map names, as the server does', () => {
    const chronicle: Chronicle = {
      dm: true,
      revision: 0,
      shelf: null,
      episodes: [],
      people: [],
      memberships: [],
    }
    const none = { chapters: [], pictures: [], threads: [], plots: [] }
    expect(episodeInUse(chronicle, none, 2)).toBe(false)
    expect(episodeInUse(chronicle, { ...none, chapters: [{ episode: 2 }] }, 2)).toBe(true)
    expect(
      episodeInUse(chronicle, { ...none, pictures: [{ episode: 2, removed_at: null }] }, 2),
    ).toBe(true)
    // A picture taken out of the album no longer names it.
    expect(
      episodeInUse(chronicle, { ...none, pictures: [{ episode: 2, removed_at: 'x' }] }, 2),
    ).toBe(false)
    expect(
      episodeInUse(chronicle, { ...none, threads: [{ from_episode: 1, until_episode: 2 }] }, 2),
    ).toBe(true)
    expect(
      episodeInUse(chronicle, { ...none, plots: [{ from_episode: 1, closed_episode: 2 }] }, 2),
    ).toBe(true)
  })
})

describe('monograms', () => {
  it('keeps unique letters and separates the ones people would share', () => {
    const cast = ['Maren', 'Mauro', 'Maeris', 'Mara', 'Leovigildo', 'El Leviatán', 'Vera Sinhierro']
    const letters = monograms(cast.map((name) => ({ id: name, name })))
    expect(letters.get('Vera Sinhierro')).toBe('VS')
    expect(letters.get('Maren')).toBe('MN')
    expect(letters.get('Mauro')).toBe('MO')
    expect(letters.get('Maeris')).toBe('MS')
    expect(letters.get('Mara')).toBe('MA')
    expect(letters.get('Leovigildo')).toBe('LO')
    expect(letters.get('El Leviatán')).toBe('LN')
    expect(new Set(letters.values()).size).toBe(cast.length)
  })

  it('falls back to a later free letter, then to the plain letters', () => {
    const letters = monograms([
      { id: 'a', name: 'Ana' },
      { id: 'b', name: 'Ania' },
      { id: 'c', name: 'Aa' },
    ])
    expect(new Set(letters.values()).size).toBe(3)
    expect(
      monograms([
        { id: 'x', name: 'Al' },
        { id: 'y', name: 'Al' },
      ]).get('y'),
    ).toBe('AL')
  })
})
