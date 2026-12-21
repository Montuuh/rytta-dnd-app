import { describe, expect, it, vi } from 'vitest'
import { closedSheet, escapeAction, sheetReducer, type SheetAction } from './sheet-stack'

const run = (...actions: SheetAction[]) => actions.reduce(sheetReducer, closedSheet)
const origin = { label: 'Resultados de «agarrado»', closeAll: vi.fn() }

describe('the reference sheet and the overlay it was opened from (RYT-257)', () => {
  it('keeps the way back to the results through the terms touched inside', () => {
    const opened = run({ type: 'open', id: 'condition.grappled', origin })
    expect(opened).toEqual({ ids: ['condition.grappled'], origin })
    const deeper = sheetReducer(opened, { type: 'open', id: 'condition.incapacitated' })
    expect(deeper.origin).toBe(origin)
    expect(sheetReducer(deeper, { type: 'back' })).toEqual(opened)
  })

  it('goes back one step at a time, and forgets the origin once closed', () => {
    const opened = run(
      { type: 'open', id: 'a', origin },
      { type: 'open', id: 'b' },
      { type: 'back' },
      { type: 'back' },
    )
    expect(opened).toEqual(closedSheet)
    expect(sheetReducer(opened, { type: 'open', id: 'c' }).origin).toBeNull()
  })

  it('closes everything at once, or only the definition that was deleted', () => {
    const opened = run({ type: 'open', id: 'a', origin }, { type: 'open', id: 'b' })
    expect(sheetReducer(opened, { type: 'close' })).toEqual(closedSheet)
    expect(sheetReducer(opened, { type: 'close', id: 'a' })).toEqual({ ids: ['b'], origin })
  })

  it('answers Escape with one step over another overlay, and by closing otherwise', () => {
    expect(escapeAction(run({ type: 'open', id: 'a', origin }))).toEqual({ type: 'back' })
    expect(escapeAction(run({ type: 'open', id: 'a' }))).toEqual({ type: 'close' })
  })

  it('does not stack the definition already on top, nor grow without end', () => {
    expect(run({ type: 'open', id: 'a' }, { type: 'open', id: 'a' }).ids).toEqual(['a'])
    const many = Array.from({ length: 20 }, (_, at): SheetAction => ({
      type: 'open',
      id: String(at),
    }))
    expect(run(...many).ids).toHaveLength(12)
  })
})
