import { describe, expect, it } from 'vitest'
import { emptyLootGold, lootGoldOf, lootGoldReady } from './loot-gold'
import {
  allocationsOf,
  fromBatch,
  knownAfter,
  lootAllocationSchema,
  lootFailure,
  lootPeople,
  newLine,
  settled,
  toggled,
  usualRecipients,
  whereTo,
} from './loot-lines'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [bruna, ilse, tomas, sael] = [id(1), id(2), id(3), id(4)] as [string, string, string, string]
const [potion, lantern] = [id(11), id(12)] as [string, string]
const people = [
  { id: bruna, name: 'Bruna' },
  { id: ilse, name: 'Ilse' },
  { id: tomas, name: 'Tomás' },
]
const revision = () => 7

describe('RYT-265 the destinations of a line', () => {
  it('starts in the stash with a group, and with the only character without one', () => {
    expect(usualRecipients(people)).toEqual([])
    expect(usualRecipients([])).toEqual([])
    expect(usualRecipients(people.slice(0, 1))).toEqual([bruna])
  })
  it('settles a line laid down before the group was read, and leaves a chosen one alone', () => {
    expect(settled(newLine(potion, 1), [bruna]).recipients).toEqual([bruna])
    expect(settled(newLine(potion, 1, []), [bruna]).recipients).toEqual([])
    expect(settled(newLine(potion, 1, [ilse]), []).recipients).toEqual([ilse])
  })
  it('is never without destination: taking the last face away leaves it in the stash', () => {
    const one = toggled([], ilse)
    expect(one).toEqual([ilse])
    const none = toggled(one, ilse)
    expect(allocationsOf([newLine(potion, 2, none)], revision)).toEqual([
      { stash: true, definition_id: potion, quantity: 2, revision: 7 },
    ])
  })
})

describe('RYT-265 what is sent', () => {
  it('gives the quantity to each destination', () => {
    expect(allocationsOf([newLine(potion, 2, [ilse, sael])], revision)).toEqual([
      { character_id: ilse, definition_id: potion, quantity: 2, revision: 7 },
      { character_id: sael, definition_id: potion, quantity: 2, revision: 7 },
    ])
  })
  it('joins two lines of one thing for the same destination, and only those', () => {
    const lines = [newLine(potion, 1, []), newLine(potion, 2, []), newLine(potion, 2, [ilse])]
    expect(allocationsOf(lines, revision)).toEqual([
      { stash: true, definition_id: potion, quantity: 3, revision: 7 },
      { character_id: ilse, definition_id: potion, quantity: 2, revision: 7 },
    ])
    expect(lines.map((line) => line.quantity)).toEqual([1, 2, 2])
  })
  it('sends the gold to the stash or to each person, never to both', () => {
    const gold = { ...emptyLootGold([]), amount: 120, reason: ' El faro ' }
    expect(lootGoldOf(gold)).toEqual({ stash: 120, reason: 'El faro' })
    expect(lootGoldOf({ ...gold, recipients: [ilse, tomas], reason: '' })).toEqual({
      lines: [
        { character_id: ilse, amount: 120 },
        { character_id: tomas, amount: 120 },
      ],
    })
    expect(lootGoldOf(emptyLootGold([]))).toBeNull()
    expect(lootGoldReady(emptyLootGold([ilse]))).toBe(false)
    expect(lootGoldReady(gold)).toBe(true)
  })
})

describe('RYT-265 a saved batch keeps its destinations', () => {
  const thing = { definition_id: potion, quantity: 3 }
  it('reads the ones of before and the ones with the stash', () => {
    const before = [
      { character_id: bruna, ...thing },
      { character_id: ilse, ...thing },
      { character_id: ilse, definition_id: lantern, quantity: 1 },
    ]
    expect(fromBatch(before).map(({ itemId, recipients }) => [itemId, recipients])).toEqual([
      [potion, [bruna, ilse]],
      [lantern, [ilse]],
    ])
    const mixed = [{ stash: true as const, ...thing }, ...before]
    expect(fromBatch(mixed).map(({ itemId, recipients }) => [itemId, recipients])).toEqual([
      [potion, []],
      [potion, [bruna, ilse]],
      [lantern, [ilse]],
    ])
  })
  it('refuses an allocation without a destination', () => {
    expect(lootAllocationSchema.safeParse(thing).success).toBe(false)
    expect(lootAllocationSchema.safeParse({ stash: false, ...thing }).success).toBe(false)
    expect(lootAllocationSchema.parse({ stash: true, ...thing, event_id: id(9) })).toEqual({
      stash: true,
      ...thing,
    })
  })
})

describe('RYT-265 where everything goes', () => {
  it('names what each one receives and leaves the rest to the stash', () => {
    const allocations = allocationsOf(
      [newLine(potion, 3, []), newLine(lantern, 1, [ilse])],
      revision,
    )
    expect(whereTo(allocations, { amount: 120, recipients: [] }, people)).toEqual({
      people: [{ names: ['Ilse'], things: [{ itemId: lantern, quantity: 1 }] }],
      stash: [{ itemId: potion, quantity: 3 }, { gold: 120 }],
    })
  })
  it('says once what several receive alike', () => {
    const allocations = allocationsOf([newLine(potion, 2, [tomas, bruna])], revision)
    expect(whereTo(allocations, { amount: 5, recipients: [bruna, tomas, ilse] }, people)).toEqual({
      people: [
        { names: ['Bruna', 'Tomás'], things: [{ itemId: potion, quantity: 2 }, { gold: 5 }] },
        { names: ['Ilse'], things: [{ gold: 5 }] },
      ],
      stash: [],
    })
  })
})

describe('RYT-265 who can receive', () => {
  const row = {
    classKey: null,
    portraitPath: null,
    user_id: id(90),
    is_active: true,
    absent: false,
    archived_at: null,
  }
  it('puts who came first, then who did not, then the characters of nobody', () => {
    const rows = [
      { ...row, id: id(5), name: 'Koro', user_id: null },
      { ...row, id: sael, name: 'Sael', is_active: false, absent: true },
      { ...row, id: ilse, name: 'Ilse' },
      { ...row, id: id(6), name: 'Reserva', is_active: false },
      { ...row, id: id(7), name: 'Archivado', archived_at: '2026-11-01T00:00:00Z' },
      { ...row, id: bruna, name: 'Bruna' },
    ]
    expect(lootPeople(rows).map(({ name, away }) => [name, away])).toEqual([
      ['Ilse', false],
      ['Bruna', false],
      ['Sael', true],
      ['Koro', false],
    ])
  })
})

it('RYT-265 a failure nobody can name counts as an answer that never came', () => {
  expect(lootFailure('stale')).toBe('stale')
  expect(lootFailure('TypeError: Failed to fetch')).toBe('lost')
  expect(lootFailure('constructor')).toBe('lost')
})

it('RYT-265 a delivery without an answer is only settled by the server’s word on it', () => {
  for (const failure of ['offline', 'interrupted', 'forbidden', 'lost'] as const)
    expect(knownAfter(true, failure)).toBe('lost')
  for (const failure of ['stale', 'gone', 'stashFull', 'refused'] as const)
    expect(knownAfter(true, failure)).toBe(failure)
  expect(knownAfter(false, 'offline')).toBe('offline')
})
