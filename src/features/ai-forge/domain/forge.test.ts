import { describe, expect, it } from 'vitest'
import type { Baseline, StatBlock } from '@/features/bestiary'
import {
  adventureSchema,
  blockNumbers,
  catalogKeyOf,
  checkCr,
  crCorrection,
  crForParty,
  tableProposals,
} from './forge'

// RYT-192 to RYT-195: Rytta checks what the Forge drafts; the model never decides the numbers.
const baselines: Baseline[] = [
  { cr: '1', n: 10, xp: 200, ac: 13, hp: 30, attack: 4, dc: 13 },
  { cr: '2', n: 10, xp: 450, ac: 13, hp: 45, attack: 4, dc: 13 },
  { cr: '3', n: 10, xp: 700, ac: 13, hp: 60, attack: 5, dc: 13 },
  { cr: '4', n: 10, xp: 1100, ac: 14, hp: 75, attack: 5, dc: 14 },
  { cr: '5', n: 10, xp: 1800, ac: 15, hp: 90, attack: 6, dc: 15 },
  { cr: '6', n: 10, xp: 2300, ac: 15, hp: 105, attack: 6, dc: 15 },
  { cr: '7', n: 10, xp: 2900, ac: 15, hp: 120, attack: 6, dc: 15 },
  { cr: '8', n: 10, xp: 3900, ac: 16, hp: 135, attack: 7, dc: 16 },
]

const block = (hp: string, ac: string, action: string): StatBlock => ({
  name: 'Ahogado',
  meta: 'Mediano no muerto',
  ac,
  initiative: '+0 (10)',
  hp,
  speed: '9 m',
  abilities: {},
  details: {},
  cr: '5',
  sections: [{ kind: 'actions', entries: [{ key: 'grab', name: 'Agarrar', text: [action] }] }],
})

describe('Forge checks (RYT-192)', () => {
  it('proposes a CR from the party level, within the CR list', () => {
    expect(crForParty([4, 4, 5, 4])).toBe('4')
    expect(crForParty([null, null])).toBe('1')
    expect(crForParty([])).toBe('1')
    expect(crForParty([40])).toBe('30')
  })

  it('reads hit points, AC, attack bonus and DC from a stat block in either language', () => {
    expect(
      blockNumbers(
        block('90 (12d8 + 36)', '15', 'Tirada de ataque cuerpo a cuerpo: +6, alcance 1,5 m.'),
      ),
    ).toEqual({ hp: 90, ac: 15, attack: 6, dc: null })
    expect(
      blockNumbers(block('59', '13 (natural armor)', 'Constitution Saving Throw: DC 14.')),
    ).toEqual({
      hp: 59,
      ac: 13,
      attack: null,
      dc: 14,
    })
  })

  it('flags a creature more than one CR from the request and says what to aim at', () => {
    const fits = checkCr(block('90 (12d8+36)', '15', 'Melee Attack Roll: +6'), '5', baselines)
    expect(fits).toMatchObject({ requested: '5', off: false })
    const strong = block('140 (16d10+52)', '16', 'Melee Attack Roll: +7')
    const off = checkCr(strong, '3', baselines)
    expect(off.off).toBe(true)
    const text = crCorrection(off, strong, baselines)
    expect(text).toContain('asked for CR 3')
    expect(text).toContain('hit points 140')
    expect(text).toContain('about 60 hit points')
    // Without baselines nothing is claimed.
    expect(checkCr(strong, '3', [])).toEqual({ requested: '3', low: null, high: null, off: false })
  })
})

describe('Table proposals (RYT-193)', () => {
  it('keeps well-formed encounter groups and drops malformed replies', () => {
    expect(
      tableProposals('encounter', {
        groups: [{ title: 'Puente', note: 'De noche', creatures: [{ ref: 'bandit', count: 4 }] }],
      }),
    ).toEqual([
      {
        kind: 'encounter',
        title: 'Puente',
        note: 'De noche',
        creatures: [{ ref: 'bandit', count: 4 }],
      },
    ])
    expect(
      tableProposals('encounter', { groups: [{ title: 'x', note: '', creatures: [] }] }),
    ).toEqual([])
    expect(tableProposals('encounter', 'nonsense')).toEqual([])
  })

  it('turns shop, loot, hook and NPC replies into proposals', () => {
    expect(
      tableProposals('shop', {
        items: [
          { item_id: 'a', note: '' },
          { item_id: 'b', note: '' },
        ],
      }),
    ).toEqual([{ kind: 'shop', itemIds: ['a', 'b'] }])
    expect(tableProposals('shop', { items: [] })).toEqual([])
    expect(
      tableProposals('loot', { items: [{ item_id: 'a', quantity: 2 }], note: 'Cofre' }),
    ).toEqual([{ kind: 'loot', note: 'Cofre', items: [{ itemId: 'a', quantity: 2 }] }])
    expect(tableProposals('hook', { title: 'Mineros', summary: 's', body: 'b' })).toEqual([
      { kind: 'hook', title: 'Mineros', summary: 's', body: 'b' },
    ])
    expect(tableProposals('npc', { name: ' ', look: '', wants: '', knows: '' })).toEqual([])
  })

  it('maps Forge creature references to bestiary catalog keys', () => {
    expect(catalogKeyOf('bandit')).toBe('srd:bandit')
    expect(catalogKeyOf('ab12cd34--ghoul')).toBe('srd:ab12cd34--ghoul')
    expect(catalogKeyOf('template:5f0c')).toBe('hb:5f0c')
  })
})

describe('Adventures (RYT-195)', () => {
  it('accepts an outline by session and refuses an empty one', () => {
    const session = {
      title: 'El pueblo callado',
      summary: 's',
      quests: [{ title: 'Mineros', summary: 's', body: 'b' }],
      npcs: [{ name: 'Ilse', look: 'l', wants: 'w', knows: 'k' }],
      encounters: [
        { title: 'Galería', difficulty: 'moderate', creatures: [{ ref: 'ghoul', count: 2 }] },
      ],
      loot: [{ item_id: 'x', name: 'Poción', quantity: 1 }],
    }
    expect(
      adventureSchema.safeParse({ title: 'Minas', premise: 'p', sessions: [session] }).success,
    ).toBe(true)
    expect(adventureSchema.safeParse({ title: 'Minas', premise: 'p', sessions: [] }).success).toBe(
      false,
    )
  })
})
