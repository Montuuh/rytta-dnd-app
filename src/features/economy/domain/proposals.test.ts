import { describe, expect, it } from 'vitest'
import { checkLoot, checkStock } from './proposals'
import { character, definition, holding, id, snapshotOf } from './fixtures'

const party = [character(1), character(2), character(3), character(4)]
const rare = (n: number) =>
  definition(n, { name: `Rare ${n}`, rarity: 'rare', category: 'gear', value_gp: 4000 })

describe('RYT-209 Forge proposals are checked before the DM accepts them', () => {
  const level4 = { campaign: { party_level: 4, level_since: null, suggested_level: null } }

  it('flags three rare items at level 4', () => {
    const snapshot = snapshotOf({
      ...level4,
      characters: party,
      definitions: [rare(1), rare(2), rare(3)],
    })
    const issues = checkLoot(snapshot, [
      { itemId: id('d', 1), quantity: 1 },
      { itemId: id('d', 2), quantity: 1 },
      { itemId: id('d', 3), quantity: 1 },
    ])
    expect(issues).toContainEqual({
      kind: 'allotment',
      rarity: 'rare',
      added: 3,
      count: 3,
      due: 0,
      level: 4,
    })
    // One sentence for the rarity, not one per item.
    expect(issues).toHaveLength(1)
  })

  it('counts what the party already holds and ignores loot with no magic', () => {
    const potion = definition(5, { name: 'Rope', value_gp: 1 })
    const snapshot = snapshotOf({
      ...level4,
      characters: party,
      definitions: [rare(1), potion],
      holdings: [holding(1, 1)],
    })
    expect(checkLoot(snapshot, [{ itemId: potion.id, quantity: 2 }])).toEqual([])
    expect(
      checkLoot(snapshot, [{ itemId: id('d', 1), quantity: 1 }]).find(
        (i) => i.kind === 'allotment',
      ),
    ).toMatchObject({
      kind: 'allotment',
      added: 1,
      count: 2,
    })
  })

  it('says nothing when the party has no level or nobody is active', () => {
    expect(
      checkLoot(
        snapshotOf({
          definitions: [rare(1)],
          campaign: { party_level: null, level_since: null, suggested_level: null },
        }),
        [{ itemId: id('d', 1), quantity: 3 }],
      ),
    ).toEqual([])
  })

  it('flags stock priced outside its rarity and an item far above the tier', () => {
    const cheap = definition(1, { name: 'Cloak', rarity: 'rare', category: 'gear', value_gp: 50 })
    const snapshot = snapshotOf({ ...level4, characters: party, definitions: [cheap, rare(2)] })
    const issues = checkStock(snapshot, [cheap.id, id('d', 2), cheap.id])
    expect(issues.filter((issue) => issue.kind === 'band')).toEqual([
      { kind: 'band', item: 'Cloak', priceGp: 50, refGp: 4000, high: false, rarity: 'rare' },
    ])
    expect(issues.filter((issue) => issue.kind === 'tier').map((issue) => issue.item)).toEqual([
      'Cloak',
      'Rare 2',
    ])
  })
})
