import { describe, expect, it } from 'vitest'
import type { InventoryEvent } from './item'
import { kitStatusSchema, kitUndoError, kitUndoSchema, kitUnits, ledgerRows } from './starting-kit'

const kit = 'c0000000-0000-4000-8000-000000000001'
let n = 0
const event = (over: Partial<InventoryEvent>): InventoryEvent => ({
  id: `a0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  character_id: 'b0000000-0000-4000-8000-000000000001',
  item_id: 'd0000000-0000-4000-8000-000000000001',
  actor_id: null,
  kind: 'grant',
  quantity_delta: 1,
  after_value: {},
  undo_of: null,
  undone_by: null,
  created_at: '2026-12-21T10:00:00Z',
  kit_id: null,
  ...over,
})

describe('RYT-247 a starting kit in the Bitácora', () => {
  it('folds a kit into one line where its newest event is, beside the other events', () => {
    const use = event({ kind: 'use', quantity_delta: -1 })
    const rows = ledgerRows([
      use,
      event({ kind: 'equip', quantity_delta: 0, kit_id: kit }),
      event({ quantity_delta: 20, kit_id: kit }),
      event({ quantity_delta: 1, kit_id: kit }),
    ])
    expect(rows.map((row) => row.type)).toEqual(['event', 'kit'])
    expect(rows[1]).toMatchObject({ phase: 'grant', units: 21, undone: false })
  })

  it('reads a kit as undone once its undo is there, and gives the undo its own line', () => {
    const rows = ledgerRows([
      event({ kind: 'undo', quantity_delta: -20, kit_id: kit }),
      event({ kind: 'unequip', quantity_delta: 0, kit_id: kit }),
      event({ quantity_delta: 20, kit_id: kit }),
      event({ quantity_delta: 1, kit_id: kit }),
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ phase: 'undo', units: 20 })
    expect(rows[1]).toMatchObject({ phase: 'grant', units: 21, undone: true })
  })

  it('counts the units a kit gave when its grants are among the events', () => {
    const events = [event({ quantity_delta: 2, kit_id: kit }), event({ quantity_delta: 3 })]
    expect(kitUnits(events, kit)).toBe(2)
    expect(kitUnits(events, 'c0000000-0000-4000-8000-000000000009')).toBeNull()
  })

  it('reads the undo answer and its refusals', () => {
    expect(
      kitUndoSchema.parse({
        kit_id: kit,
        items_back: [{ definition_id: kit, qty: 3 }],
        items_gone: [],
        gold_back: 15,
        gold_short: 6,
      }).gold_short,
    ).toBe(6)
    expect(kitUndoError('Already undone')).toBe('undone')
    expect(kitUndoError('Forbidden')).toBe('forbidden')
    expect(kitUndoError('Failed to fetch')).toBe('unavailable')
  })

  it('reads the kit status the server answers, and refuses an unknown block', () => {
    const status = kitStatusSchema.parse({
      status: 'granted',
      kit_id: kit,
      granted_at: '2026-12-21T10:00:00Z',
      gold: 21,
      can_claim: false,
      blocked: null,
      can_undo: true,
    })
    expect(status.can_undo).toBe(true)
    expect(() =>
      kitStatusSchema.parse({ ...status, status: 'none', blocked: 'somewhere' }),
    ).toThrow()
  })
})
