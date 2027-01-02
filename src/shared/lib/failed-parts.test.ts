import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeLink {
  rel: string
  href: string
  gone = false
  onload = () => {}
  onerror = () => {}
  constructor(href: string, rel = 'modulepreload') {
    this.href = href
    this.rel = rel
  }
  cloneNode() {
    return new FakeLink(this.href, this.rel)
  }
  /** As the browser does: the new link asks for the file as soon as it is in the page. */
  replaceWith(link: FakeLink) {
    // One that has left the page has no place to give: nothing loads, and nothing is said.
    if (this.gone) return
    this.gone = true
    placed.push(link.href)
    queueMicrotask(() => {
      if (answers.get(link.href)) return link.onload()
      report({ target: link })
      link.onerror()
    })
  }
}
const placed: string[] = []
let report: (event: { target: unknown }) => void = () => {}
let loadPart: (typeof import('./failed-parts'))['loadPart']
let isLoadError: (typeof import('./failed-parts'))['isLoadError']
let askForFailedParts: (typeof import('./failed-parts'))['askForFailedParts']
const answers = new Map<string, boolean>()
const asked = vi.fn((href: string, _init?: RequestInit) =>
  answers.get(href) === undefined
    ? Promise.reject(new Error('offline'))
    : Promise.resolve({ ok: answers.get(href) }),
)
const pastTheCache = expect.objectContaining({ cache: 'reload' })

/** What the boot script asked for and did not come. */
let failedBefore: FakeLink[] = []

beforeEach(async () => {
  vi.resetModules()
  answers.clear()
  asked.mockClear()
  placed.length = 0
  vi.stubGlobal('HTMLLinkElement', FakeLink)
  vi.stubGlobal('document', {
    addEventListener: (_type: string, listener: typeof report) => (report = listener),
    querySelectorAll: () => failedBefore,
  })
  vi.stubGlobal('fetch', asked)
  ;({ loadPart, isLoadError, askForFailedParts } = await import('./failed-parts'))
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
    expect(asked).toHaveBeenCalledWith('/a.js', pastTheCache)
  })
  it('RYT-288 is known also when it failed before the app ran', async () => {
    failedBefore = [new FakeLink('/early.js')]
    vi.resetModules()
    ;({ loadPart } = await import('./failed-parts'))
    failedBefore = []
    answers.set('/early.js', true)
    await expect(loadPart(failsOnce())).resolves.toBe('here')
    expect(asked).toHaveBeenCalledWith('/early.js', pastTheCache)
  })
  it('fails as it did while the server or the network does not give it', async () => {
    report({ target: new FakeLink('/a.js') })
    await expect(loadPart(failsOnce())).rejects.toThrow('part')
    answers.set('/a.js', false)
    await expect(loadPart(failsOnce())).rejects.toThrow('part')
    answers.set('/a.js', true)
    await expect(loadPart(failsOnce())).resolves.toBe('here')
  })
  it('RYT-288 waits a moment to be told which file it was', async () => {
    answers.set('/late.js', true)
    const loading = loadPart(failsOnce())
    setTimeout(() => report({ target: new FakeLink('/late.js') }), 10)
    await expect(loading).resolves.toBe('here')
    expect(asked).toHaveBeenCalledWith('/late.js', pastTheCache)
  })
  it('RYT-289 waits once for each error: the same one again is said at once', async () => {
    const error = new Error('part')
    const load = () => Promise.reject(error)
    await expect(loadPart(load)).rejects.toBe(error)
    const again = loadPart(load).catch(() => 'said')
    const later = new Promise((late) => setTimeout(late, 20, 'late'))
    expect(await Promise.race([again, later])).toBe('said')
  })
  it('RYT-289 is given up when nobody answers in ten seconds, and can be asked for again', async () => {
    vi.useFakeTimers()
    try {
      report({ target: new FakeLink('/silent.js') })
      asked.mockImplementationOnce(
        (_href, init) =>
          new Promise((_, refuse) =>
            init?.signal?.addEventListener('abort', () => refuse(new Error('aborted'))),
          ),
      )
      const ended = vi.fn()
      const loading = loadPart(failsOnce()).catch(ended)
      await vi.advanceTimersByTimeAsync(9_900)
      expect(ended).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(200)
      await loading
      expect(ended).toHaveBeenCalledOnce()
      answers.set('/silent.js', true)
      await expect(askForFailedParts()).resolves.toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
  it('RYT-289 a file that is coming is not cut, however long it takes', async () => {
    vi.useFakeTimers()
    try {
      report({ target: new FakeLink('/slow.js') })
      answers.set('/slow.js', true)
      await expect(loadPart(failsOnce())).resolves.toBe('here')
      await vi.advanceTimersByTimeAsync(20_000)
      expect(asked.mock.calls[0]![1]!.signal!.aborted).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
  it('RYT-288 comes with its styles when they were what failed', async () => {
    report({ target: new FakeLink('/screens.css', 'stylesheet') })
    answers.set('/screens.css', true)
    await expect(loadPart(failsOnce())).resolves.toBe('here')
    expect(placed).toEqual(['/screens.css'])
    // Once here it is not asked for again.
    await askForFailedParts()
    expect(placed).toHaveLength(1)
  })
  it('RYT-288 two parts that lose their styles together both come', async () => {
    report({ target: new FakeLink('/one.css', 'stylesheet') })
    report({ target: new FakeLink('/two.css', 'stylesheet') })
    answers.set('/one.css', true)
    answers.set('/two.css', true)
    await expect(Promise.all([loadPart(failsOnce()), loadPart(failsOnce())])).resolves.toEqual([
      'here',
      'here',
    ])
    // Each style has one new link, whoever asked for it.
    expect([...placed].sort()).toEqual(['/one.css', '/two.css'])
  })
  it('RYT-288 does not come without its styles, and asks for them again the next time', async () => {
    report({ target: new FakeLink('/screens.css', 'stylesheet') })
    await expect(loadPart(failsOnce())).rejects.toThrow('part')
    await expect(askForFailedParts()).resolves.toBe(false)
    answers.set('/screens.css', true)
    await expect(askForFailedParts()).resolves.toBe(true)
    // Only once it can be had is there a new link: the browser would remember one more failure.
    expect(placed).toEqual(['/screens.css'])
  })
  it('asks for nothing when no part is known to have failed', async () => {
    report({ target: { rel: 'preload', href: '/a.css' } })
    await expect(loadPart(failsOnce())).rejects.toThrow('part')
    expect(asked).not.toHaveBeenCalled()
  })
  it('is told apart from a crash of the part', async () => {
    const error = await loadPart(failsOnce()).catch((thrown: unknown) => thrown)
    expect(isLoadError(error)).toBe(true)
    expect(isLoadError(new Error('part'))).toBe(false)
    expect(isLoadError(null)).toBe(false)
  })
  it('counts as back when two retries ask for it at once', async () => {
    report({ target: new FakeLink('/a.js') })
    answers.set('/a.js', true)
    expect(await Promise.all([askForFailedParts(), askForFailedParts()])).toEqual([true, true])
  })
})
