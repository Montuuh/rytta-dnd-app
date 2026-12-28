import { describe, expect, it } from 'vitest'
import { knownAfter, lootAllocationSchema, lootFailure, lootPeople, toggled } from './loot-lines'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [bruna, ilse, sael] = [id(1), id(2), id(4)] as [string, string, string]

it('RYT-265 an allocation without a destination is refused', () => {
  const thing = { definition_id: id(11), quantity: 3 }
  expect(toggled(toggled([], ilse), ilse)).toEqual([])
  expect(lootAllocationSchema.safeParse(thing).success).toBe(false)
  expect(lootAllocationSchema.safeParse({ stash: false, ...thing }).success).toBe(false)
  expect(lootAllocationSchema.parse({ stash: true, ...thing, event_id: id(9) })).toEqual({
    stash: true,
    ...thing,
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
    gold: 0,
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
    expect(lootPeople(rows).map(({ name, away, spare }) => [name, away, spare])).toEqual([
      ['Ilse', false, false],
      ['Bruna', false, false],
      ['Sael', true, false],
      ['Koro', false, true],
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
