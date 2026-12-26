import { describe, expect, it } from 'vitest'
import {
  goldPayload,
  movementPageSchema,
  planGold,
  riverOf,
  splitEvenly,
  type GoldDraft,
  type Person,
} from './gold'
import { riverLevelSchema } from './snapshot'

const people: Person[] = [
  { id: 'b', name: 'Bera', gold: 100 },
  { id: 'a', name: 'Arin', gold: 40 },
  { id: 'c', name: 'Cal', gold: 5 },
]
const draft = (patch: Partial<GoldDraft> = {}): GoldDraft => ({
  direction: 'give',
  split: 'even',
  total: 100,
  each: {},
  selected: ['a', 'b', 'c'],
  reason: 'Quest',
  ...patch,
})

describe('RYT-211 splitting gold', () => {
  it('gives the cents left over to the first characters by name', () => {
    const shares = splitEvenly(100, people)
    expect(shares.get('a')).toBe(33.34)
    expect(shares.get('b')).toBe(33.33)
    expect(shares.get('c')).toBe(33.33)
    expect([...shares.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(100, 2)
  })
  it('skips a character when there is less than a cent for everyone', () => {
    const shares = splitEvenly(0.02, people)
    expect([...shares.keys()]).toEqual(['a', 'b'])
  })
})

describe('RYT-211 planning a movement', () => {
  it('previews each purse after a gift', () => {
    const plan = planGold(draft(), people)
    expect(plan.issue).toBeNull()
    expect(plan.rows.find((row) => row.id === 'a')).toMatchObject({ before: 40, after: 73.34 })
    expect(plan.total).toBe(100)
  })
  it('waits for a reason, then for who, then for an amount', () => {
    expect(planGold(draft({ reason: '  ' }), people).issue).toBe('reason')
    expect(planGold(draft({ selected: [] }), people).issue).toBe('nobody')
    expect(planGold(draft({ total: null }), people).issue).toBe('total')
    expect(planGold(draft({ total: 0.02 }), people).issue).toBe('tooSmall')
  })
  it('asks an amount for every character ticked when each has their own', () => {
    expect(planGold(draft({ split: 'each', each: { a: 10, b: 5 } }), people).issue).toBe('amount')
    expect(planGold(draft({ split: 'each', each: { a: 10, b: 5, c: 1 } }), people).issue).toBeNull()
  })
  it('refuses a charge that leaves a purse below zero and names who cannot pay', () => {
    const plan = planGold(
      draft({ direction: 'charge', split: 'each', each: { a: 10, c: 6 }, selected: ['a', 'c'] }),
      people,
    )
    expect(plan.issue).toBe('insufficient')
    expect(plan.short.map((row) => row.name)).toEqual(['Cal'])
    const fine = planGold(
      draft({ direction: 'charge', split: 'each', each: { a: 10, c: 5 }, selected: ['a', 'c'] }),
      people,
    )
    expect(fine.issue).toBeNull()
    expect(fine.rows.find((row) => row.id === 'c')?.after).toBe(0)
  })
  it('builds the payload the server takes', () => {
    const even = draft()
    expect(goldPayload(even, planGold(even, people).rows, { questId: 'q' })).toEqual({
      split: 'even',
      total: 100,
      characters: ['b', 'a', 'c'],
      reason: 'Quest',
      quest_id: 'q',
    })
    const each = draft({ split: 'each', each: { a: 10, b: 5, c: 1 } })
    expect(goldPayload(each, planGold(each, people).rows, { promiseId: 'p' })).toEqual({
      split: 'each',
      lines: [
        { character_id: 'b', amount: 5 },
        { character_id: 'a', amount: 10 },
        { character_id: 'c', amount: 1 },
      ],
      reason: 'Quest',
      promise_id: 'p',
    })
    const charge = draft({ direction: 'charge', split: 'each', each: { a: 10 }, selected: ['a'] })
    expect(goldPayload(charge, planGold(charge, people).rows, {})).toEqual({
      lines: [{ character_id: 'a', amount: 10 }],
      reason: 'Quest',
    })
  })
})

describe('RYT-247 reading the journal', () => {
  it('parses a starting kit row', () => {
    const page = movementPageSchema.parse({
      movements: [
        {
          id: 'm1',
          character_id: 'a',
          character_name: 'Arin',
          delta: 19,
          balance_after: 19,
          kind: 'starting',
          reason: 'Guerrero · Soldado',
          group_id: 'k1',
          reverses_group: null,
          reconstructed: false,
          created_at: '2027-02-14T12:00:00Z',
          undone: false,
        },
      ],
      next_before: null,
    })
    expect(page.movements[0]!.kind).toBe('starting')
  })

  it('reads gold put in the stash, and a campaign without a party level (RYT-265)', () => {
    const level = {
      level: null,
      from: null,
      to: null,
      sources: { award: 10, loot: 5, sale: 0, manual_in: 0 },
      sinks: { purchase: 0, charge: 0, manual_out: 1 },
      transfers: 0,
    }
    expect(riverLevelSchema.parse(level).level).toBeNull()
    const stash = {
      gold: 146,
      holdings: [],
      river: [{ from: null, loot: 120, sale: 25.5, manual_in: 3, manual_out: 5 }],
      reward_groups: 1,
    }
    const [read] = riverOf({ river: [level], stash })
    expect(read).toMatchObject({
      sources: { award: 10, loot: 125, sale: 25.5, manual_in: 3 },
      sinks: { manual_out: 6 },
    })
    expect(riverOf({ river: [level] })).toEqual([level])
    expect(
      riverOf({ river: [{ ...level, from: '2026-12-01T00:00:00Z' }], stash })[0],
    ).toMatchObject({
      sources: { loot: 5 },
    })
  })
})
