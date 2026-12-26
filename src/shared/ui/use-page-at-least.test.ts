import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { holdAside, pageAtLeast } from './use-page-at-least'

const attributes = new Map<string, string>()
const resized = new Set<() => void>()
let width = 0
let letter = 16

/** The window's own queries count in the browser's letter, which the page's text does not change. */
const matchMedia = (query: string) => ({
  matches: width / 16 >= Number(/min-width: ([\d.]+)em/.exec(query)![1]),
})
const page = (px: number, text = 16) => {
  width = px
  letter = text
  for (const changed of resized) changed()
}

describe('the width of the page with something beside it', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      matchMedia,
      get innerWidth() {
        return width
      },
      innerHeight: 820,
      addEventListener: (_: string, run: () => void) => resized.add(run),
      removeEventListener: (_: string, run: () => void) => resized.delete(run),
    })
    vi.stubGlobal('document', {
      documentElement: {
        setAttribute: (name: string, value: string) => void attributes.set(name, value),
        removeAttribute: (name: string) => void attributes.delete(name),
      },
    })
    vi.stubGlobal('getComputedStyle', () => ({ fontSize: `${letter}px` }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    attributes.clear()
    resized.clear()
  })

  it('is the window’s while the page is alone, whatever the size of the text', () => {
    page(992)
    expect(pageAtLeast(62)).toBe(true)
    page(991)
    expect(pageAtLeast(62)).toBe(false)
    page(1180, 24)
    expect(pageAtLeast(62)).toBe(true)
    expect(attributes.has('data-aside')).toBe(false)
  })
  it('loses the column that stands beside it, and gets it back', () => {
    page(1180)
    const aside = holdAside()
    expect(pageAtLeast(62)).toBe(false)
    page(1440)
    expect(pageAtLeast(62)).toBe(true)
    expect(pageAtLeast(75)).toBe(false)
    page(1180)
    aside.release()
    expect(pageAtLeast(62)).toBe(true)
    expect(resized.size).toBe(0)
  })
  it('counts in the reader’s letters: the column grows with them', () => {
    page(1440, 24)
    const aside = holdAside()
    expect(pageAtLeast(62)).toBe(false)
    aside.release()
  })
  it('says when what is left is as narrow as a phone', () => {
    page(820)
    const aside = holdAside()
    expect(attributes.get('data-aside')).toBe('narrow')
    page(1180)
    expect(attributes.get('data-aside')).toBe('')
    // Larger letters without another window: the column measures itself again.
    letter = 24
    aside.measure()
    expect(attributes.get('data-aside')).toBe('narrow')
    aside.release()
    expect(attributes.has('data-aside')).toBe(false)
  })
})
