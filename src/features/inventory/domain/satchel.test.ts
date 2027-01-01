import { describe, expect, it } from 'vitest'
import type { ItemDefinition, ItemStack } from './item'
import { satchelGroups } from './satchel'

const definition = (id: string, over: Partial<ItemDefinition> = {}) =>
  ({ id, category: 'gear', slot_kind: 'none', properties: {}, ...over }) as ItemDefinition
const defs = new Map(
  [
    definition('potion', { category: 'consumable' }),
    definition('ration', { category: 'consumable' }),
    definition('sword', { category: 'weapon', slot_kind: 'one_hand' }),
    definition('weapon+1', { category: 'weapon', properties: { bases: ['longsword'] } }),
    definition('rope'),
    definition('ring', { slot_kind: 'ring' }),
  ].map((d) => [d.id, d]),
)
let n = 0
const stack = (definition_id: string, quantity = 1, over: Partial<ItemStack> = {}) =>
  ({ id: `s${++n}`, definition_id, quantity, equipped_slot: null, ...over }) as ItemStack

describe('RYT-292 the piles of a satchel', () => {
  it('parts what is used, what is worn and the rest, and keeps what is on', () => {
    const groups = satchelGroups(
      [
        stack('ring', 1, { equipped_slot: 'ring_1' }),
        stack('sword', 1, { equipped_slot: 'main_hand' }),
        stack('rope', 2),
        stack('weapon+1'),
        stack('sword'),
        stack('ration', 3),
        stack('potion', 2),
        stack('potion', 5),
        stack('gone'),
      ],
      defs,
    )
    expect(
      groups.map(({ group, piles }) => [group, piles.map((p) => [p.stack.definition_id, p.total])]),
    ).toEqual([
      [
        'use',
        [
          ['ration', 3],
          ['potion', 7],
        ],
      ],
      [
        'wear',
        [
          ['weapon+1', 1],
          ['sword', 1],
        ],
      ],
      ['rest', [['rope', 2]]],
      [
        'worn',
        [
          ['ring', 1],
          ['sword', 1],
        ],
      ],
    ])
  })
  it('two rings of a kind are two, and a named copy is its own', () => {
    const [worn, named] = satchelGroups(
      [
        stack('ring', 1, { equipped_slot: 'ring_2' }),
        stack('ring', 1, { equipped_slot: 'ring_1' }),
        stack('rope'),
        stack('rope', 1, { custom_name: 'Anchor' }),
      ],
      defs,
    ).reverse()
    expect(worn!.piles.map((p) => p.stack.equipped_slot)).toEqual(['ring_1', 'ring_2'])
    expect(named!.piles).toHaveLength(2)
  })
  it('an empty satchel has no piles', () => expect(satchelGroups([], defs)).toEqual([]))
})
