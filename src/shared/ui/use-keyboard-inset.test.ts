import { describe, expect, it } from 'vitest'
import { visibleArea } from './use-keyboard-inset'

describe('what the on-screen keyboard leaves in sight', () => {
  it('is the whole page without one, or where the browser cannot tell', () => {
    expect(visibleArea(844, { height: 844, offsetTop: 0, scale: 1 })).toEqual({
      inset: 0,
      height: 844,
    })
    expect(visibleArea(844, null)).toEqual({ inset: 0, height: 844 })
  })
  it('ends where the keyboard starts', () => {
    expect(visibleArea(844, { height: 508, offsetTop: 0, scale: 1 })).toEqual({
      inset: 336,
      height: 508,
    })
  })
  it('follows the page the browser pushed up to show the field', () => {
    expect(visibleArea(844, { height: 508, offsetTop: 120, scale: 1 })).toEqual({
      inset: 216,
      height: 508,
    })
  })
  it('is not fooled by a page zoomed in by hand', () => {
    expect(visibleArea(844, { height: 422, offsetTop: 200, scale: 2 })).toEqual({
      inset: 0,
      height: 844,
    })
  })
})
