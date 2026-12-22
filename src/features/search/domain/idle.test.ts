import { describe, expect, it } from 'vitest'
import type { GlossaryEntry } from '@/features/glossary'
import { idleSearch, type IdleFacts, type IdleSection } from './idle'
import type { SearchEntryOf } from './types'

const entry = (id: string, name: string): GlossaryEntry => ({
  id,
  category: id.startsWith('action.') ? 'action' : 'condition',
  source: 'srd',
  edition: '2024',
  name,
  otherName: null,
  aliases: [],
  otherAliases: [],
  autolink: true,
})
const conditions = [
  entry('condition.grappled', 'Agarrado'),
  entry('condition.prone', 'Derribado'),
  entry('condition.exhaustion', 'Cansancio'),
]
const actionKeys = [
  'attack',
  'dash',
  'disengage',
  'dodge',
  'help',
  'hide',
  'influence',
  'magic',
  'ready',
  'search',
  'study',
  'utilize',
]
const catalogOf = (keys: string[], listed = conditions) => {
  const entries = [...listed, ...keys.map((key) => entry(`action.${key}`, key))]
  return { entries, byId: new Map([...conditions, ...entries].map((one) => [one.id, one])) }
}
const member = (id: string, over = {}) => ({
  id,
  is_own: false,
  is_assigned: true,
  conditions: [] as string[] | null,
  exhaustion: 0 as number | null,
  ...over,
})
const fighter = (name: string, over = {}) => ({
  name,
  is_active: false,
  is_own: false,
  conditions: [] as string[],
  ...over,
})
const fight = (
  combatants: ReturnType<typeof fighter>[],
  status: 'active' | 'ended' = 'active',
) => ({
  encounter: { status },
  combatants,
})
const facts = (over: Partial<IdleFacts> = {}): IdleFacts => ({
  role: 'player',
  preview: null,
  modules: ['party', 'combat', 'glossary'],
  party: [member('tomas', { is_own: true }), member('ilse', { conditions: ['prone'] })],
  combat: null,
  catalog: catalogOf(actionKeys),
  bodiesReady: true,
  recents: [],
  go: [],
  offline: false,
  pagePath: '/campaign/c/glossary',
  ...over,
})
const own = (over: object) => [member('tomas', { is_own: true, ...over })]
const kinds = (over: Partial<IdleFacts>) => idleSearch(facts(over)).sections.map((one) => one.kind)
const section = <K extends IdleSection['kind']>(over: Partial<IdleFacts>, kind: K) =>
  idleSearch(facts(over)).sections.find(
    (one): one is Extract<IdleSection, { kind: K }> => one.kind === kind,
  )

describe('RYT-257 before typing: a Player', () => {
  it('offers only the field and the rules page when there is nothing to say', () => {
    expect(idleSearch(facts())).toMatchObject({ sections: [], offline: false, explore: true })
    expect(idleSearch(facts({ pagePath: null })).explore).toBe(false)
  })

  it('has somewhere to start for whoever has nothing else', () => {
    // The categories of the page; without it, rules many look for that this campaign lists.
    expect(idleSearch(facts()).otherwise).toEqual({
      kind: 'browse',
      categories: ['condition', 'action'],
    })
    expect(idleSearch(facts({ pagePath: null })).otherwise).toEqual({
      kind: 'known',
      ids: ['condition.grappled', 'condition.prone', 'action.dodge'],
    })
    expect(idleSearch(facts({ catalog: null })).otherwise).toBeNull()
  })

  it('reads the one condition they have', () => {
    expect(section({ party: own({ conditions: ['grappled'] }) }, 'affects')!.conditions).toEqual([
      { id: 'condition.grappled', name: 'Agarrado', level: null, readable: true },
    ])
  })

  it('reads the first of several and lists the rest, exhaustion last with its level', () => {
    const party = own({ conditions: ['grappled', 'prone'], exhaustion: 2 })
    const listed = section({ party }, 'affects')!.conditions
    expect(listed.map((one) => [one.name, one.level, one.readable])).toEqual([
      ['Agarrado', null, true],
      ['Derribado', null, false],
      ['Cansancio', 2, false],
    ])
  })

  it('names the conditions while the texts have not loaded, and waits for the index', () => {
    const party = own({ conditions: ['grappled'] })
    expect(section({ party, bodiesReady: false }, 'affects')!.conditions[0]!.readable).toBe(false)
    expect(kinds({ party, catalog: null })).toEqual([])
  })

  it('never shows the conditions of a teammate, nor fails on a row that is not shared', () => {
    expect(kinds({})).toEqual([])
    expect(kinds({ party: own({ conditions: null, exhaustion: null }) })).toEqual([])
    expect(kinds({ party: null })).toEqual([])
  })

  it('still explains a condition the campaign no longer lists', () => {
    const party = own({ conditions: ['grappled'] })
    const catalog = catalogOf(actionKeys, [])
    expect(section({ party, catalog }, 'affects')!.conditions).toHaveLength(1)
  })

  it('offers six actions on their turn, and how many there are', () => {
    const combat = fight([fighter('Tomás', { is_own: true, is_active: true })])
    const turn = section({ combat }, 'turn')!
    expect(turn.shown).toEqual(
      ['attack', 'help', 'dash', 'disengage', 'dodge', 'hide'].map((key) => `action.${key}`),
    )
    expect(turn.all).toHaveLength(12)
    const fewer = catalogOf(actionKeys.filter((key) => key !== 'hide' && key !== 'study'))
    const hidden = section({ combat, catalog: fewer }, 'turn')!
    expect([hidden.shown.length, hidden.all.length]).toEqual([5, 10])
  })

  it('offers no actions on the turn of another, before or after a fight, or with Combat off', () => {
    const mine = fighter('Tomás', { is_own: true, is_active: true })
    expect(kinds({ combat: fight([fighter('Ilse', { is_active: true })]) })).toEqual([])
    expect(kinds({ combat: fight([{ ...mine, is_active: false }]) })).toEqual([])
    expect(kinds({ combat: fight([mine], 'ended') })).toEqual([])
    expect(kinds({ combat: { encounter: null, combatants: [] } })).toEqual([])
    // The cached fight of a module that was just turned off.
    expect(kinds({ combat: fight([mine]), modules: ['party'] })).toEqual([])
  })

  it('puts what affects them first, then their turn, then up to five recent searches', () => {
    const over = {
      party: own({ conditions: ['grappled'] }),
      combat: fight([fighter('Tomás', { is_own: true, is_active: true })]),
      recents: ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis'],
    }
    expect(kinds(over)).toEqual(['affects', 'turn', 'recent'])
    expect(section(over, 'recent')!.queries).toEqual(['uno', 'dos', 'tres', 'cuatro', 'cinco'])
  })

  it('keeps everything it knows without connection, and says so', () => {
    const offline = idleSearch(facts({ offline: true, recents: ['cobertura'] }))
    expect(offline).toMatchObject({ offline: true, sections: [{ kind: 'recent' }] })
  })
})

describe('RYT-257 before typing: the DM', () => {
  const go = [{ id: 'panel-home', kind: 'go' }] as unknown as SearchEntryOf<'go'>[]
  const acting = fight([
    fighter('Goblin jefe', { is_active: true, conditions: ['grappled', 'prone'] }),
    fighter('Tomás', { conditions: ['prone'] }),
  ])

  it('sees the last searches, then the panels and actions', () => {
    expect(kinds({ role: 'dm', go, recents: ['goblin'] })).toEqual(['recent', 'go'])
  })

  it('sees in between the conditions of whoever is acting, with Combat off for Players too', () => {
    const over = { role: 'dm' as const, go, recents: ['goblin'], combat: acting, modules: [] }
    expect(kinds(over)).toEqual(['recent', 'acting', 'go'])
    expect(section(over, 'acting')).toMatchObject({
      name: 'Goblin jefe',
      conditions: [{ name: 'Agarrado', readable: true }, { name: 'Derribado' }],
    })
  })

  it('gets no empty section when whoever is acting has no condition', () => {
    const combat = fight([fighter('Ilse', { is_active: true })])
    expect(kinds({ role: 'dm', go, combat })).toEqual(['go'])
  })

  it('in Player view sees that Player, never their own searches, panels or actions', () => {
    const over = {
      go,
      recents: ['traidor'],
      party: [member('tomas', { conditions: ['grappled'] }), member('ilse', { is_own: true })],
    }
    expect(kinds({ ...over, preview: { characterId: 'tomas' } })).toEqual(['affects'])
    expect(kinds({ ...over, preview: { characterId: null } })).toEqual([])
  })
})
