import { afterEach, describe, expect, it, vi } from 'vitest'
import { inUse } from './in-use'

const page = (field: boolean | null, overlays: number[]) =>
  vi.stubGlobal('document', {
    activeElement: field === null ? null : { matches: () => field },
    querySelectorAll: () =>
      overlays.map((boxes) => ({ getClientRects: () => ({ length: boxes }) })),
  })

describe('inUse', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('a field with the focus or an overlay on screen is in use', () => {
    page(true, [])
    expect(inUse()).toBe(true)
    page(false, [0, 1])
    expect(inUse()).toBe(true)
  })
  it('a quiet page, and one that only keeps closed overlays, is not', () => {
    page(false, [])
    expect(inUse()).toBe(false)
    page(null, [0])
    expect(inUse()).toBe(false)
  })
})
