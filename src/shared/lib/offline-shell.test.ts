import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerOfflineShell } from './offline-shell'

const origin = 'https://rytta.app'
const file = (name: string) => ({ name: `${origin}/assets/${name}` })

/** A page served by the worker of one build while the next one arrives, or not. */
function stage() {
  const worker = () => ({
    told: [] as string[][],
    postMessage(message: { urls: string[] }) {
      this.told.push(message.urls.map((url) => url.replace(`${origin}/assets/`, '')))
    },
  })
  const registration = Object.assign(new EventTarget(), {
    active: worker(),
    installing: null as ReturnType<typeof worker> | null,
    waiting: null as ReturnType<typeof worker> | null,
  })
  const container = Object.assign(new EventTarget(), {
    controller: {},
    ready: Promise.resolve(registration),
    register: () => Promise.resolve(registration),
  })
  type Listener = (list: { getEntries: () => { name: string }[] }) => void
  let observed: Listener = () => {}
  vi.stubGlobal('navigator', { serviceWorker: container })
  vi.stubGlobal('location', { origin, search: '' })
  vi.stubGlobal('document', { readyState: 'complete' })
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('performance', {
    getEntriesByType: () => [file('index.js'), { name: 'https://x.supabase.co/rest/v1/campaigns' }],
  })
  vi.stubGlobal(
    'PerformanceObserver',
    class {
      constructor(listener: Listener) {
        observed = listener
      }
      observe() {}
      disconnect() {
        observed = () => {}
      }
    },
  )
  return {
    registration,
    load: (name: string) => observed({ getEntries: () => [file(name)] }),
    /** The browser finds the worker of another build. */
    find() {
      const next = worker()
      registration.installing = next
      registration.dispatchEvent(new Event('updatefound'))
      return next
    },
  }
}

describe('what the page hands over to the offline shell', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const start = async () => {
    registerOfflineShell('/', true)
    await vi.advanceTimersByTimeAsync(0)
  }

  it('is every file of its own it loads, and nothing of another origin', async () => {
    const { registration, load } = stage()
    await start()
    load('party.js')
    expect(registration.active.told).toEqual([['index.js'], ['party.js']])
  })
  it('goes also to the worker of the new build that waits: its cache is the one that stays', async () => {
    const { registration, load, find } = stage()
    await start()
    load('party.js')
    const next = find()
    expect(next.told).toEqual([['index.js', 'party.js']])
    registration.installing = null
    registration.waiting = next
    load('leaves.js')
    expect(next.told.at(-1)).toEqual(['leaves.js'])
    expect(registration.active.told.at(-1)).toEqual(['leaves.js'])
  })
  it('goes to that worker an hour later too: a part may be opened for the first time then', async () => {
    const { registration, load, find } = stage()
    await start()
    const next = find()
    registration.installing = null
    registration.waiting = next
    await vi.advanceTimersByTimeAsync(3_600_000)
    load('leaves.js')
    expect(next.told.at(-1)).toEqual(['leaves.js'])
    // The one that serves the page keeps what it fetches by itself.
    expect(registration.active.told).toEqual([['index.js']])
    // Another release meanwhile: that worker is of a build this page is not of.
    const later = find()
    load('party.js')
    expect(later.told).toEqual([])
    expect(next.told.at(-1)).toEqual(['party.js'])
  })
  it('never fills the cache of a build this page is not of', async () => {
    const { find } = stage()
    await start()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(find().told).toEqual([])
  })
})
