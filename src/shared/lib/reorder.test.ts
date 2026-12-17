import { describe, expect, it } from 'vitest'
import { moveBefore, reorderWithin } from './reorder'

describe('reordering lists', () => {
  it('moves an item before another place, up or down', () => {
    expect(moveBefore(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b'])
    expect(moveBefore(['a', 'b', 'c'], 'a', 3)).toEqual(['b', 'c', 'a'])
    expect(moveBefore(['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'a', 'c'])
    expect(moveBefore(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'b', 'c'])
    expect(moveBefore(['a', 'b'], 'x', 0)).toEqual(['a', 'b'])
  })

  it('puts a group in its own places and leaves the rest alone', () => {
    expect(reorderWithin(['a', 'x', 'b', 'y', 'c'], ['c', 'a', 'b'])).toEqual([
      'c',
      'x',
      'a',
      'y',
      'b',
    ])
  })
})
