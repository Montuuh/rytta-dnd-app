import { describe, expect, it } from 'vitest'
import {
  chronicleError,
  factionSlot,
  groupCast,
  initials,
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
    expect(factionSlot('Eryndor')).toBe(factionSlot(' eryndor '))
    expect(factionSlot('')).toBe(6)
    expect(parseAliases(' Isolde, isolde , La Reina,')).toEqual(['Isolde', 'La Reina'])
    expect(chronicleError('Stale revision')).toBe('stale')
    expect(chronicleError('Unavailable')).toBe('gone')
  })
})
