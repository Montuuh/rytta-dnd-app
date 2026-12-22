import { describe, expect, it } from 'vitest'
import {
  closedShell,
  focusOrder,
  isTight,
  sheetHeight,
  shellReducer,
  stepTo,
  type ShellState,
} from './shell'

const open: ShellState = { ...closedShell, open: true }

describe('one opening of the search', () => {
  it('opens clean, whatever the last one left', () => {
    const left = { ...closedShell, query: 'agarrado', expanded: ['rule' as const], active: 'x' }
    expect(shellReducer(left, { type: 'open' })).toEqual(open)
  })
  it('opening twice changes nothing', () => {
    const typed = { ...open, query: 'agarrado' }
    expect(shellReducer(typed, { type: 'open' })).toBe(typed)
  })
  it('keeps the words while the sheet leaves and drops them once it is gone', () => {
    const leaving = shellReducer({ ...open, query: 'agarrado' }, { type: 'close' })
    expect(leaving).toMatchObject({ open: false, query: 'agarrado' })
    expect(shellReducer(leaving, { type: 'gone' })).toBe(closedShell)
  })
  it('a sheet that opened again before the last one left is not emptied', () => {
    const typed = { ...open, query: 'ag' }
    expect(shellReducer(typed, { type: 'gone' })).toBe(typed)
  })
  it('new words fold the groups and pick the first result again', () => {
    const state = { ...open, query: 'a', expanded: ['rule' as const], active: 'rule:x', keys: true }
    expect(shellReducer(state, { type: 'type', query: 'ag' })).toEqual({
      ...open,
      query: 'ag',
      keys: true,
    })
  })
  it('the same words again change nothing, and nothing is typed into a closed search', () => {
    const typed = { ...open, query: 'ag' }
    expect(shellReducer(typed, { type: 'type', query: 'ag' })).toBe(typed)
    expect(shellReducer(closedShell, { type: 'type', query: 'ag' })).toBe(closedShell)
  })
  it('unfolding a group picks the first row it brings', () => {
    expect(shellReducer(open, { type: 'expand', kind: 'rule', next: 'rule:4' })).toMatchObject({
      expanded: ['rule'],
      active: 'rule:4',
    })
    expect(shellReducer(open, { type: 'all-actions', next: 'turn:x' })).toMatchObject({
      allActions: true,
      active: 'turn:x',
    })
  })
  it('picking the same row twice changes nothing', () => {
    const picked = shellReducer(open, { type: 'pick', id: 'rule:1', keys: true })
    expect(picked).toMatchObject({ active: 'rule:1', keys: true })
    expect(shellReducer(picked, { type: 'pick', id: 'rule:1', keys: true })).toBe(picked)
  })
})

describe('arrows', () => {
  it.each([
    ['ArrowDown', 0, 1],
    ['ArrowDown', 2, 0],
    ['ArrowUp', 0, 2],
    ['Home', 2, 0],
    ['End', 0, 2],
    ['a', 0, null],
    ['ArrowDown', -1, 0],
    ['ArrowUp', -1, 2],
  ])('%s from %i goes to %s', (key, at, to) => {
    expect(stepTo(key, at, 3)).toBe(to)
  })
  it('has nowhere to go without rows', () => expect(stepTo('ArrowDown', -1, 0)).toBeNull())
})

describe('where focus goes', () => {
  it.each([
    ['closed', ['opener', 'trigger', 'main']],
    ['left', ['main']],
    ['stayed', ['field']],
  ] as const)('%s', (event, order) => expect(focusOrder(event)).toEqual(order))
})

it('leaves a strip of the page above the sheet, unless the keyboard leaves too little', () => {
  expect(sheetHeight({ height: 844, inset: 0 })).toBe(717)
  expect(sheetHeight({ height: 508, inset: 336 })).toBe(458)
  expect(sheetHeight({ height: 331, inset: 336 })).toBe(331)
})

it('pins nothing but the field once hardly a few lines are left at the reader’s text size', () => {
  expect(isTight(508, 16)).toBe(false)
  expect(isTight(331, 16)).toBe(true)
  expect(isTight(508, 24)).toBe(true)
})
