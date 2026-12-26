import { describe, expect, it } from 'vitest'
import type { Combatant, CombatState } from '@/features/combat'
import { goingOn } from './now'

const one = (name: string, more: Partial<Combatant> = {}): Combatant => ({
  id: name,
  kind: 'npc',
  side: 'enemy',
  name,
  in_turn_order: !more.hidden && !more.defeated,
  is_active: false,
  is_own: false,
  can_act: true,
  defeated: false,
  ...more,
})
const fight = (combatants: Combatant[], status = 'active') =>
  ({ encounter: { status }, combatants }) as unknown as CombatState
const names = (combatants: Combatant[], tableView = false) =>
  goingOn(fight(combatants), { tableView }).map(({ name }) => name)

const table = [
  one('Bruna', { concentration: 'Bendición' }),
  one('Tomas'),
  one('Bandido 1', { is_active: true }),
  one('Bandido 2'),
  one('Ilse', { conditions: ['poisoned'] }),
  one('Sael', { exhaustion: 2 }),
]

describe('what is going on in the fight', () => {
  it('is whoever has the turn, with nothing on them too, then who has something, as they act', () => {
    expect(names(table)).toEqual(['Bandido 1', 'Ilse', 'Sael', 'Bruna'])
  })
  it('says who has the turn and who comes next, when they are the next one', () => {
    const turns = (list: Combatant[]) =>
      goingOn(fight(list), { tableView: false }).map(({ turn }) => turn)
    expect(turns(table)).toEqual(['now', null, null, null])
    expect(turns(table.filter(({ name }) => name !== 'Bandido 2'))).toEqual([
      'now',
      'next',
      null,
      null,
    ])
    expect(turns([one('Sola', { is_active: true })])).toEqual(['now'])
  })
  it('leaves out the defeated, but for the one who has the turn', () => {
    const down = { defeated: true, conditions: ['prone' as const] }
    expect(names([one('Tomas', down), one('Ilse', { is_active: true })])).toEqual(['Ilse'])
    expect(names([one('Tomas', { ...down, is_active: true })])).toEqual(['Tomas'])
  })
  it('is nothing before the fight, after it and without one', () => {
    for (const status of ['draft', 'initiative', 'ended'])
      expect(goingOn(fight(table, status), { tableView: false })).toEqual([])
    expect(goingOn(undefined, { tableView: false })).toEqual([])
    expect(goingOn({ encounter: null, combatants: [] }, { tableView: false })).toEqual([])
  })

  const behind = [
    one('Bandido 1', { is_active: true }),
    one('Acechador', { hidden: true, conditions: ['invisible'], concentration: 'Oscuridad' }),
    one('Marga', {
      id: 'c3',
      public_name: 'Encapuchada',
      conditions: ['prone'],
      image_path: 'marga.webp',
      srd_id: 'spy',
      class_key: 'rogue',
    }),
    one('Lobo', { conditions: ['prone'], image_path: 'lobo.webp', srd_id: 'wolf' }),
  ]
  it('marks who is hidden, and never says they come next', () => {
    const [, hidden, next] = goingOn(fight(behind), { tableView: false })
    expect(hidden).toMatchObject({ name: 'Acechador', hidden: true, turn: null })
    expect(next).toMatchObject({ name: 'Marga', hidden: false, turn: 'next' })
    expect(next?.face).toMatchObject({ image_path: 'marga.webp', srd_id: 'spy' })
  })
  it('keeps from the table view who is hidden and who goes by another name', () => {
    const seen = goingOn(fight(behind), { tableView: true })
    expect(seen.map(({ name }) => name)).toEqual(['Bandido 1', 'Encapuchada', 'Lobo'])
    expect(JSON.stringify(seen)).not.toMatch(/Acechador|Marga|marga|spy|rogue|wolf/)
    expect(seen[2]?.face.image_path).toBe('lobo.webp')
  })

  const on: Partial<Combatant> = {
    kind: 'character',
    side: 'party',
    conditions: ['poisoned'],
    exhaustion: 2,
    concentration: 'Bendición',
  }
  const party = [
    one('Bandido 1', { is_active: true }),
    one('Sael', { ...on, shares_live: true }),
    // Without a Player the server says the same as for a Player who does not share.
    one('Ilse', { ...on, shares_live: false }),
    one('Tomas', on),
    one('Bruna', { ...on, shares_live: true, public_name: 'Peregrina' }),
  ]
  it('keeps from the table view what a Player does not share, and all of an alias', () => {
    const seen = goingOn(fight(party), { tableView: true })
    expect(seen.map(({ name }) => name)).toEqual(['Bandido 1', 'Sael'])
    expect(seen[1]).toMatchObject({
      conditions: ['poisoned'],
      exhaustion: 2,
      concentration: 'Bendición',
    })
    expect(goingOn(fight(party), { tableView: false })).toHaveLength(5)
  })
  it.each([
    ['who does not share', { shares_live: false }, 'Ilse'],
    ['whose sharing is not known', {}, 'Ilse'],
    ['with an alias', { shares_live: true, public_name: 'Peregrina' }, 'Peregrina'],
  ])('says the turn of a character %s, with nothing on them', (_, more, name) => {
    const [seen] = goingOn(fight([one('Ilse', { ...on, ...more, is_active: true })]), {
      tableView: true,
    })
    expect(seen).toMatchObject({
      name,
      turn: 'now',
      conditions: [],
      exhaustion: 0,
      concentration: null,
    })
  })
})
