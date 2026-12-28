import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { Delivery } from './report'

// RYT-276: what is noted, kept and sent. Each test starts the module anew, as opening the app does.
const id = '5d537803-5a0e-4bb6-9d20-0123456789ab'
const origin = 'https://rytta.app'
type Module = typeof import('./index')
type Sent = Record<string, unknown>

let store: Map<string, string>
let page: EventTarget
let route: string
let blocked: boolean

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 20) })
  store = new Map()
  route = `/campaign/${id}/inventory`
  blocked = false
  page = Object.assign(new EventTarget(), {
    location: { origin },
    matchMedia: () => ({ matches: false }),
  })
  vi.stubGlobal('window', page)
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0) Version/19.0 Safari/604.1',
    maxTouchPoints: 5,
    standalone: true,
  })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => {
      if (blocked) throw new Error('blocked')
      return store.get(key) ?? null
    },
    setItem: (key: string, value: string) => {
      if (blocked) throw new Error('blocked')
      store.set(key, value)
    },
    removeItem: (key: string) => void store.delete(key),
  })
  vi.resetModules()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** The app opened by somebody (null: signed out), with a server that gives these answers. */
async function open(who: string | null | undefined = 'ana', answers: Delivery[] = []) {
  const failures: Module = await import('./index')
  const identity = await import('../identity-scope')
  identity.identityChanged(who)
  const sent: Sent[] = []
  const stop = failures.followFailures({
    route: () => route,
    send: (report) => {
      sent.push({ ...report })
      return Promise.resolve(answers.shift() ?? 'accepted')
    },
  })
  await vi.advanceTimersByTimeAsync(0)
  return { failures, sent, stop, sign: identity.identityChanged }
}
const settle = () => vi.advanceTimersByTimeAsync(0)
const kept = () => JSON.parse(store.get('rytta.failures') ?? '[]') as Sent[]
const broken = (property = 'slot') =>
  new TypeError(`Cannot read properties of undefined (reading '${property}')`)

describe('what is sent', () => {
  it('says what failed, where and on what, and not whose it is by name', async () => {
    const { failures, sent } = await open()
    const report = failures.noteCrash(
      broken(),
      '\n    at Sheet (https://rytta.app/assets/a.js:1:2)',
    )
    expect(failures.failureState(report)).toBe('sending')
    await settle()
    expect(sent).toEqual([
      {
        id: report,
        at: Date.now(),
        by: 'ana',
        kind: 'crash',
        place: '/campaign/:id/inventory',
        campaign: id,
        operation: null,
        code: null,
        cause: 'TypeError:slot',
        error: 'TypeError: cannot read slot, there is no value',
        trace: 'Sheet (a.js:1:2)',
        note: null,
        build: 'dev',
        device: 'iPhone',
        browser: 'Safari',
        installed: true,
      },
    ])
    expect(failures.failureState(report)).toBe('sent')
    expect(store.has('rytta.failures')).toBe(false)
  })

  it('says the same failure once in ten minutes, and fifteen in all', async () => {
    const { failures, sent } = await open()
    failures.noteError(broken())
    failures.noteError(broken())
    await settle()
    expect(sent).toHaveLength(1)
    vi.advanceTimersByTime(11 * 60_000)
    failures.noteError(broken())
    await settle()
    expect(sent).toHaveLength(2)
    for (let i = 0; i < 40; i += 1) failures.noteError(broken(`p${i}`))
    await settle()
    expect(sent).toHaveLength(15)
    // A screen that breaks, and what somebody tells, are never too many.
    failures.noteCrash(broken())
    failures.tellProblem('Otra vez')
    await settle()
    expect(sent).toHaveLength(17)
  })

  it('says nothing of a refusal, a lost connection or data that is only strange', async () => {
    const { failures, sent } = await open()
    failures.noteError(new Error('unavailable'))
    failures.noteError(new TypeError('Failed to fetch'))
    failures.noteError('Ilse')
    await settle()
    expect(sent).toEqual([])
    failures.noteError(z.object({ gold: z.number() }).safeParse({}).error, 'read/shops')
    await settle()
    expect(sent).toMatchObject([
      { kind: 'data', operation: 'read/shops', cause: 'ZodError:gold: invalid_type (number)' },
    ])
  })

  it('listens to what breaks out of a screen, when it is of the app', async () => {
    const { sent } = await open()
    const raise = (name: string, more: object) =>
      page.dispatchEvent(Object.assign(new Event(name), more))
    raise('error', { error: null, filename: '' })
    raise('error', { error: broken(), filename: 'chrome-extension://abc/x.js' })
    raise('unhandledrejection', { reason: Object.assign(broken(), { stack: 'elsewhere' }) })
    await settle()
    expect(sent).toEqual([])
    raise('error', { error: broken('a'), filename: `${origin}/assets/x.js` })
    raise('unhandledrejection', {
      reason: Object.assign(broken('b'), { stack: `at x (${origin}/assets/x.js:1:2)` }),
    })
    await settle()
    expect(sent.map(({ kind, cause }) => [kind, cause])).toEqual([
      ['script', 'TypeError:a'],
      ['script', 'TypeError:b'],
    ])
  })

  it('is nothing at all where nobody listens', async () => {
    const failures: Module = await import('./index')
    expect(failures.noteCrash(broken())).toBeNull()
    expect(failures.tellProblem('x')).toBeNull()
    expect(store.size).toBe(0)
  })
})

describe('what waits', () => {
  it('stays on the device without an answer, and leaves a minute later or with the connection', async () => {
    const { failures, sent } = await open('ana', ['later', 'later'])
    const report = failures.noteCrash(broken())
    await settle()
    expect(failures.failureState(report)).toBe('waiting')
    expect(kept()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent).toHaveLength(2)
    page.dispatchEvent(new Event('online'))
    await settle()
    expect(failures.failureState(report)).toBe('sent')
    expect(new Set(sent.map((body) => body.id))).toEqual(new Set([report]))
    expect(kept()).toEqual([])
  })

  it('outlives a reload, for a week', async () => {
    const first = await open('ana', ['later'])
    first.failures.noteCrash(broken())
    await settle()
    first.stop()
    vi.resetModules()
    expect((await open()).sent).toHaveLength(1)
    store.set(
      'rytta.failures',
      JSON.stringify([{ ...kept()[0], id, at: Date.now(), kind: 'crash', by: 'ana' }]),
    )
    vi.advanceTimersByTime(8 * 86_400_000)
    vi.resetModules()
    expect((await open()).sent).toEqual([])
  })

  it('goes only with the account it happened to; one of nobody goes with any, as nobody’s', async () => {
    const { failures, sent, sign } = await open('ana', ['later'])
    failures.noteCrash(broken())
    await settle()
    sign('leo')
    page.dispatchEvent(new Event('online'))
    await settle()
    expect(sent).toHaveLength(1)
    sign('ana')
    await settle()
    expect(sent).toHaveLength(2)
    sign(null)
    failures.noteError(broken('door'))
    await settle()
    expect(sent.at(-1)).toMatchObject({ by: null, cause: 'TypeError:door' })
  })

  it('of before the session is known is nobody’s, takes no words, and does not hold the rest', async () => {
    const { failures, sent, sign } = await open('ana', ['later'])
    failures.noteCrash(broken())
    await settle()
    vi.resetModules()
    const early: Module = await import('./index')
    const again: Sent[] = []
    early.followFailures({
      route: () => route,
      send: (report) => (again.push({ ...report }), Promise.resolve('accepted' as const)),
    })
    const report = early.noteCrash(broken('door'))
    await settle()
    expect(again).toMatchObject([{ by: null, cause: 'TypeError:door' }])
    expect(early.takesWords(report)).toBe(false)
    expect(sent).toHaveLength(1)
    void sign
    const identity = await import('../identity-scope')
    identity.identityChanged(undefined)
    identity.identityChanged('ana')
    await settle()
    expect(again.at(-1)).toMatchObject({ by: 'ana', cause: 'TypeError:slot' })
    expect(early.takesWords(early.noteCrash(broken()))).toBe(true)
  })

  it('is forgotten when the server will never take it, and the rest go on', async () => {
    const { failures, sent } = await open('ana', ['refused'])
    const report = failures.noteCrash(broken())
    failures.tellProblem('Algo')
    await settle()
    expect(failures.failureState(report)).toBe('refused')
    expect(sent).toHaveLength(2)
    expect(kept()).toEqual([])
  })

  it('works with the storage blocked, and with rubbish in it', async () => {
    blocked = true
    const { failures, sent } = await open('ana', ['later'])
    failures.noteCrash(broken())
    await settle()
    page.dispatchEvent(new Event('online'))
    await settle()
    expect(sent).toHaveLength(2)
    blocked = false
    for (const rubbish of ['{', '7', 'null', '[1,null,{"id":5}]']) {
      store.set('rytta.failures', rubbish)
      vi.resetModules()
      expect((await open()).sent, rubbish).toEqual([])
    }
  })
})

describe('the words of a person', () => {
  it('go with a report already sent, as the same one', async () => {
    const { failures, sent } = await open()
    const report = failures.noteCrash(broken())!
    await settle()
    failures.addWords(report, '  ')
    await settle()
    expect(sent).toHaveLength(1)
    failures.addWords(report, ' Había tocado el arco ')
    expect(kept()).toMatchObject([{ id: report, note: 'Había tocado el arco' }])
    await settle()
    expect(sent.map((body) => [body.id, body.note])).toEqual([
      [report, null],
      [report, 'Había tocado el arco'],
    ])
  })

  it('are not lost while the report is on its way', async () => {
    const { failures, sent } = await open()
    const report = failures.noteCrash(broken())!
    failures.addWords(report, 'Justo antes')
    await settle()
    expect(sent.at(-1)).toMatchObject({ id: report, note: 'Justo antes' })
    expect(kept()).toEqual([])
    expect(failures.failureState(report)).toBe('sent')
  })

  it('make a report of their own, cut to what the server takes', async () => {
    const { failures, sent } = await open()
    failures.tellProblem(` El veneno no se quita ${'x'.repeat(2000)}`)
    await settle()
    expect(sent).toMatchObject([{ kind: 'told', cause: null, error: null, by: 'ana' }])
    expect(sent[0]!.note).toHaveLength(1000)
  })
})

it('names a reading by its words, never by an id', async () => {
  const { operationOfKey } = await import('./index')
  expect(operationOfKey(['private', id, 'shops', 'list', id, 3])).toBe('read/private/shops/list')
  expect(operationOfKey([id, { a: 1 }])).toBeNull()
  expect(operationOfKey(undefined)).toBeNull()
})
