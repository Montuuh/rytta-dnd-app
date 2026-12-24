import { afterEach, describe, expect, it } from 'vitest'
import { sheetStore } from './store'

const prone = { entry: 'condition.prone', line: 'condition.prone' }
const open = (leaf: 'combat' | 'road' = 'combat') => sheetStore.open({ leaf, opener: null })

describe('the state of the open sheet', () => {
  afterEach(() => sheetStore.reset())

  it('does not open twice', () => {
    open('road')
    open('combat')
    expect(sheetStore.get()).toMatchObject({ open: true, leaf: 'road' })
  })
  it('keeps the rule on screen while it leaves, and opens again at the leaf', () => {
    open()
    sheetStore.read(prone)
    sheetStore.close()
    expect(sheetStore.get().rule).toEqual(prone)
    sheetStore.gone()
    expect(sheetStore.get().rule).toBeNull()
    // Opened again before it had left: that opening is not emptied.
    open()
    sheetStore.read(prone)
    sheetStore.gone()
    expect(sheetStore.get().rule).toEqual(prone)
  })
  it('leaves the rule by the name of a leaf, its own included', () => {
    open()
    sheetStore.read(prone)
    sheetStore.show('combat')
    expect(sheetStore.get()).toMatchObject({ leaf: 'combat', rule: null })
  })
  it('remembers how far down each leaf was read until nobody may read it', () => {
    sheetStore.keepPlace('road', 240)
    open('road')
    sheetStore.close()
    expect(sheetStore.placeOf('road')).toBe(240)
    expect(sheetStore.placeOf('combat')).toBe(0)
    sheetStore.reset()
    expect(sheetStore.placeOf('road')).toBe(0)
    expect(sheetStore.get()).toMatchObject({ open: false, leaf: 'combat', rule: null })
  })
})
