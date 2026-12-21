import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeLink {
  rel = 'modulepreload'
  href: string
  constructor(href: string) {
    this.href = href
  }
}
let report: (event: { target: unknown }) => void = () => {}
let loadPart: (typeof import('./failed-parts'))['loadPart']
const answers = new Map<string, boolean>()
const asked = vi.fn((href: string) =>
  answers.get(href) === undefined
    ? Promise.reject(new Error('offline'))
    : Promise.resolve({ ok: answers.get(href) }),
)

beforeEach(async () => {
  vi.resetModules()
  answers.clear()
  asked.mockClear()
  vi.stubGlobal('HTMLLinkElement', FakeLink)
  vi.stubGlobal('document', {
    addEventListener: (_type: string, listener: typeof report) => (report = listener),
  })
  vi.stubGlobal('fetch', asked)
  ;({ loadPart } = await import('./failed-parts'))
})
afterEach(() => vi.unstubAllGlobals())

const failsOnce = () => {
  let calls = 0
  return vi.fn(() => (++calls === 1 ? Promise.reject(new Error('part')) : Promise.resolve('here')))
}

describe('a part of the app that failed to load', () => {
  it('is asked for past the cache and loaded again', async () => {
    report({ target: new FakeLink('/a.js') })
    answers.set('/a.js', true)
    const load = failsOnce()
    await expect(loadPart(load)).resolves.toBe('here')
    expect(asked).toHaveBeenCalledWith('/a.js', { cache: 'reload' })
  })
  it('fails as it did while the server or the network does not give it', async () => {
    report({ target: new FakeLink('/a.js') })
    await expect(loadPart(failsOnce())).rejects.toThrow('part')
    answers.set('/a.js', false)
    await expect(loadPart(failsOnce())).rejects.toThrow('part')
    answers.set('/a.js', true)
    await expect(loadPart(failsOnce())).resolves.toBe('here')
  })
  it('asks for nothing when no part is known to have failed', async () => {
    report({ target: { rel: 'stylesheet', href: '/a.css' } })
    await expect(loadPart(failsOnce())).rejects.toThrow('part')
    expect(asked).not.toHaveBeenCalled()
  })
})
