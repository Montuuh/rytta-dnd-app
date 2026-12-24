import { describe, expect, it } from 'vitest'
import { dropMark, dueMarks, readMarks, settleMarks, withMark, type Marks } from './marks'
import type { MyShow } from './shows'

const show = (id: string, opened = false, closed = false) => ({ id, opened, closed }) as MyShow
const at = 1_000_000
const hours = 60 * 60_000

describe('what was opened and closed, until it is known to be saved', () => {
  it('a closing holds its opening, whatever comes after', () => {
    const closed = withMark(withMark({}, 'a', false, at), 'a', true, at)
    expect(closed).toEqual({ a: { closed: true, at } })
    expect(withMark(closed, 'a', false, at)).toEqual(closed)
  })
  it('is due while the answer comes without it, and only for what is still shown', () => {
    const marks: Marks = {
      a: { closed: false, at },
      b: { closed: true, at },
      c: { closed: true, at },
    }
    expect(dueMarks(marks, [show('a'), show('b', true), show('d')])).toEqual([
      { showId: 'a', closed: false },
      { showId: 'b', closed: true },
    ])
    expect(dueMarks(marks, [show('a', true), show('b', true, true)])).toEqual([])
  })
  it('goes when the answer has it, or when nothing can still be shown', () => {
    const marks: Marks = { a: { closed: true, at }, b: { closed: true, at } }
    expect(settleMarks(marks, [show('a', true, true)], at + hours)).toEqual({ b: marks.b })
    expect(settleMarks(marks, [], at + 5 * hours)).toEqual({})
    expect(settleMarks(marks, [show('a', true)], at + 5 * hours)).toEqual({ a: marks.a })
    // The same ones are the same object: nothing to write.
    expect(settleMarks(marks, [], at)).toBe(marks)
    expect(dropMark(marks, 'a')).toEqual({ b: marks.b })
  })
  it('reads what the device kept, and nothing from anything else', () => {
    const marks: Marks = { a: { closed: true, at } }
    expect(readMarks(JSON.stringify(marks))).toEqual(marks)
    for (const kept of [null, '', '[]', '3', '{"a":1}', '{"a":null}', '{"a":{"closed":"yes"}}'])
      expect(readMarks(kept)).toEqual({})
  })
})
