import { describe, expect, it } from 'vitest'
import type { PartyMember, Worn } from '@/features/characters'
import type { ItemDefinition, ItemStack } from '@/features/inventory'
import { companions, readSheets } from './passives'

const id = (n: number) => `40000000-0000-4000-8000-00000000000${n}`
const abilities = { str: 10, dex: 14, con: 12, int: 13, wis: 15, cha: 8 }
const row = (n: number, more: object = {}) => ({
  character_id: id(n),
  status: 'complete',
  portrait_path: `pre/${n}.webp`,
  level: 5,
  base: abilities,
  bonuses: { str: 0, dex: 0, con: 0, int: 0, wis: 1, cha: 0 },
  skills: { perception: 'proficient', investigation: 'expertise' },
  caster: 'full',
  ability: 'wis',
  ...more,
})
const member = (n: number, name: string, more: Partial<PartyMember> = {}) =>
  ({
    id: id(n),
    name,
    is_assigned: true,
    sheet_status: 'complete',
    armor_class: 16,
    ...more,
  }) as PartyMember

describe('the passive values of the party', () => {
  it('are the ones of the sheet: 10, the ability and the competence', () => {
    // Wisdom 16 and Intelligence 13 at level 5: +3 for being proficient, +6 for being an expert.
    expect(readSheets([row(1)]).get(id(1))?.numbers).toEqual({
      passive: { perception: 16, insight: 13, investigation: 17 },
      spellDc: 14,
    })
  })
  it('count what is worn, as the sheet does', () => {
    const entry = (properties: object) => ({
      stack: {} as ItemStack,
      definition: { properties } as ItemDefinition,
    })
    const worn = {
      slots: new Map<string, object>([
        ['head', entry({ effects: { abilitySet: { int: 19 } } })],
        ['neck', { ...entry({ effects: { spellDcBonus: 2 } }), works: false }],
      ]),
      carried: [entry({ effects: { checkBonus: 1, spellDcBonus: 1 } })],
    } as unknown as Worn
    expect(readSheets([row(1)], new Map([[id(1), worn]])).get(id(1))?.numbers).toEqual({
      passive: { perception: 17, insight: 14, investigation: 21 },
      spellDc: 15,
    })
  })
  it('come without a spell DC for whoever casts nothing', () => {
    expect(
      readSheets([row(1, { caster: 'none', ability: null })]).get(id(1))?.numbers?.spellDc,
    ).toBe(null)
  })
  it('leave out a draft and a sheet that cannot be read, and only those', () => {
    const read = readSheets([
      row(1, { status: 'draft' }),
      row(2, { base: null }),
      { character_id: 'x' },
      null,
      row(3),
    ])
    expect([...read].map(([key, { numbers }]) => [key, numbers !== null])).toEqual([
      [id(1), false],
      [id(2), false],
      [id(3), true],
    ])
    expect(read.get(id(2))?.portrait).toBe('pre/2.webp')
    expect(() => readSheets({ message: 'no' })).toThrow()
  })
})

describe('who is at the table', () => {
  it('is whoever has a Player, in the party’s order, with numbers or without', () => {
    const sheets = readSheets([row(1), row(2, { status: 'draft' }), row(4)])
    const party = companions(
      [
        member(3, 'Tomas'),
        member(1, 'Sael'),
        member(4, 'Odo', { is_assigned: false }),
        member(2, 'Ilse'),
      ],
      sheets,
    )
    expect(party.map(({ name }) => name)).toEqual(['Tomas', 'Sael', 'Ilse'])
    expect(party.map(({ numbers }) => numbers?.passive.perception ?? null)).toEqual([
      null,
      16,
      null,
    ])
    expect(party[1]).toMatchObject({ armorClass: 16 })
  })
})
