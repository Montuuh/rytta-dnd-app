import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { chooseWindow, readMessage } from '../../scripts/lib/push-worker.mts'
import { serviceWorkerSource } from '../../scripts/lib/service-worker.mts'

// RYT-264: the generated sw.js itself, run with windows and notices of our own.
const id = '20000000-0000-4000-8000-000000000001'
const combat = `/campaign/${id}/combat`
const origin = 'https://rytta.app'
const turn = {
  v: 1,
  title: 'Te toca, Bruna',
  body: 'La Puerta de Sal',
  lang: 'es',
  tag: `turn:${id}`,
  path: combat,
  stay: [combat, `/campaign/${id}/tabletop`],
  renotify: true,
  always: false,
}

type Notice = { title: string; tag: string; data: unknown; options: Record<string, unknown> }
type Client = {
  url: string
  visibilityState: string
  focused: boolean
  /** Whether its page answers. */
  answers: boolean
  focusFails?: boolean
}
type Listener = (event: unknown) => void

function worker({ base = '/', windows = [] as Client[], apple = false, optionsFail = false } = {}) {
  const listeners = new Map<string, Listener>()
  const log: string[] = []
  const posted: unknown[] = []
  const shown: Notice[] = []
  const history: Notice[] = []
  const wrap = (notice: Notice) => ({
    tag: notice.tag,
    data: notice.data,
    close: () => {
      const at = shown.indexOf(notice)
      if (at >= 0) shown.splice(at, 1)
    },
  })
  // One touch allows one focus or one new window; the second is refused, as Chrome does.
  let turns = 0
  const interact = (what: string) => {
    if (turns === 0) throw new Error(`InvalidAccessError: ${what}`)
    turns--
    log.push(what)
  }
  const clients = windows.map((one) => ({
    ...one,
    async focus() {
      if (one.focusFails) throw new Error('not allowed')
      interact(`focus ${one.url}`)
      return this
    },
    postMessage(message: unknown, ports: MessagePort[]) {
      posted.push(message)
      if (one.answers) ports[0]!.postMessage(true)
    },
  }))
  const self = {
    location: { origin },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    clients: {
      matchAll: async () => clients,
      openWindow: async (url: string) => interact(`open ${url}`),
    },
    registration: {
      getNotifications: async () => shown.map(wrap),
      async showNotification(title: string, options: Record<string, unknown> = {}) {
        if (optionsFail && 'badge' in options) throw new TypeError('no')
        const tag = (options.tag as string | undefined) ?? ''
        // Every browser but Apple's puts it in the place of the one with its tag.
        const same = shown.findIndex((one) => one.tag === tag && tag !== '')
        if (same >= 0 && !apple) shown.splice(same, 1)
        const notice = { title, tag, data: options.data, options }
        shown.push(notice)
        history.push(notice)
      },
    },
  }
  // The wait for a page that says nothing, shortened.
  const timers = { setTimeout: (run: () => void) => setTimeout(run, 50), clearTimeout }
  runInContext(
    serviceWorkerSource({ buildId: 'b1', base, shell: [base] }),
    createContext({ self, URL, MessageChannel, Date, ...timers }),
  )
  const fire = async (type: string, event: Record<string, unknown>) => {
    let work: Promise<unknown> = Promise.resolve()
    listeners.get(type)!({ ...event, waitUntil: (promise: Promise<unknown>) => (work = promise) })
    await work
  }
  return {
    log,
    posted,
    shown,
    history,
    push: (data?: string) =>
      fire('push', {
        data: data === undefined ? null : { json: () => JSON.parse(data) as unknown },
      }),
    touch: (data: unknown) => {
      turns = 1
      return fire('notificationclick', { notification: { data, close: () => log.push('close') } })
    },
    ask: (data: unknown, ports: unknown[] = []) => listeners.get('message')!({ data, ports }),
  }
}
const json = (change: object = {}) => JSON.stringify({ ...turn, ...change })
const client = (path: string, change: Partial<Client> = {}): Client => ({
  url: origin + path,
  visibilityState: 'hidden',
  focused: false,
  answers: true,
  ...change,
})
const visible = { visibilityState: 'visible', focused: true }

describe('a push', () => {
  it('shows its notice with the words, the icons of the build and its screen', async () => {
    const w = worker({ base: '/rytta-dnd-app/' })
    await w.push(json())
    expect(w.shown).toHaveLength(1)
    expect(w.shown[0]).toMatchObject({
      title: 'Te toca, Bruna',
      options: {
        body: 'La Puerta de Sal',
        lang: 'es',
        renotify: true,
        icon: '/rytta-dnd-app/icons/icon-192.png',
        badge: '/rytta-dnd-app/icons/badge-96.png',
        data: { tag: turn.tag, path: combat },
      },
    })
  })
  it('takes the place of the last with its tag, and leaves the others', async () => {
    const w = worker()
    await w.push(json({ tag: 'gift:x', title: 'Tienes botín nuevo', renotify: false }))
    await w.push(json())
    await w.push(json({ title: 'Te toca, Sael' }))
    expect(w.shown.map((one) => one.title)).toEqual(['Tienes botín nuevo', 'Te toca, Sael'])
  })
  it('on Apple closes the last first, and a quiet one does not ring again', async () => {
    const w = worker({ apple: true })
    await w.push(json({ always: true }))
    await w.push(json({ always: true, title: 'Te toca, Sael' }))
    expect(w.shown.map((one) => one.title)).toEqual(['Te toca, Sael'])
    expect(w.shown[0]!.options.silent).toBeUndefined()
    const gift = json({ always: true, tag: 'gift:x', title: 'Tienes botín nuevo', renotify: false })
    await w.push(gift)
    expect(w.shown.at(-1)!.options.silent).toBeUndefined()
    await w.push(gift)
    expect(w.shown).toHaveLength(2)
    expect(w.shown.at(-1)!.options.silent).toBe(true)
  })
  it('with Rytta on screen shows nothing where the browser allows it', async () => {
    const w = worker({ windows: [client('/', visible)] })
    await w.push(json())
    expect(w.history).toEqual([])
  })
  it('with Rytta open but not on screen shows it', async () => {
    const w = worker({ windows: [client('/')] })
    await w.push(json())
    expect(w.shown).toHaveLength(1)
  })
  it('with Rytta on screen on Apple shows it and closes it', async () => {
    const w = worker({ apple: true, windows: [client('/', visible)] })
    await w.push(json({ always: true }))
    expect(w.history).toHaveLength(1)
    expect(w.shown).toEqual([])
  })
  it.each([
    ['nothing', undefined],
    ['no JSON', '{nope'],
    ['null', 'null'],
    ['a list', '[1]'],
    ['another version', json({ v: 2 })],
    ['no title', json({ title: '  ' })],
  ])('with %s still shows a plain Rytta that opens the app', async (_name, data) => {
    const w = worker()
    await w.push(data)
    expect(w.shown).toHaveLength(1)
    expect(w.shown[0]).toMatchObject({ title: 'Rytta', data: { path: '/' } })
  })
  it('unreadable with Rytta on screen is shown and closed: the browser is not known', async () => {
    const w = worker({ windows: [client('/', visible)] })
    await w.push('{nope')
    expect(w.history).toHaveLength(1)
    expect(w.shown).toEqual([])
  })
  it('a browser that refuses the options still shows the words', async () => {
    const w = worker({ optionsFail: true })
    await w.push(json())
    expect(w.shown[0]).toMatchObject({ title: 'Te toca, Bruna', data: { path: combat } })
  })
  it('an address that is not ours never travels with the notice', async () => {
    const w = worker()
    await w.push(json({ path: 'https://evil.test/' }))
    expect(w.shown[0]!.data).toMatchObject({ path: '/' })
  })
})

describe('a touched notice', () => {
  const data = { tag: turn.tag, path: combat, stay: turn.stay }
  it('without a window opens its screen, under the base', async () => {
    const w = worker({ base: '/rytta-dnd-app/' })
    await w.touch(data)
    expect(w.log).toEqual(['close', `open ${origin}/rytta-dnd-app${combat}`])
  })
  it('with a window brings it to the front and lets its page move', async () => {
    const w = worker({ windows: [client(`/campaign/${id}/party`)] })
    await w.touch(data)
    expect(w.log).toEqual(['close', `focus ${origin}/campaign/${id}/party`])
    expect(w.posted).toEqual([
      { type: 'rytta-open', path: combat, stay: turn.stay, until: expect.any(Number) },
    ])
  })
  it('never moves a window that does not answer: another one opens', async () => {
    const w = worker({ windows: [client('/settings', { answers: false })] })
    await w.touch(data)
    expect(w.log).toEqual(['close', `open ${origin}${combat}`])
  })
  it('opens another when the browser does not bring it to the front', async () => {
    const w = worker({ windows: [client('/', { focusFails: true })] })
    await w.touch(data)
    expect(w.log).toEqual(['close', `open ${origin}${combat}`])
  })
  it.each([
    [{ path: 'https://evil.test/', stay: [] }],
    [{ path: '//evil.test/x' }],
    [{ path: '/admin' }],
    [null],
  ])('with %j opens the start and nothing else', async (foreign) => {
    const w = worker()
    await w.touch(foreign)
    expect(w.log.at(-1)).toBe(`open ${origin}/`)
  })
})

describe('the window that comes to the front', () => {
  const at = (path: string, visible = false, focused = false) => ({
    url: origin + path,
    visible,
    focused,
  })
  const choose = (...all: ReturnType<typeof at>[]) => chooseWindow(all, combat, '/')
  it('is the visible one, then the campaign, then any', () => {
    expect(choose(at(`/campaign/${id}`), at('/', true))).toBe(1)
    expect(choose(at('/'), at(`/campaign/${id}/party`))).toBe(1)
    expect(choose(at('/', true), at('/', true, true))).toBe(1)
    expect(choose(at('/'))).toBe(0)
    expect(choose()).toBe(-1)
  })
  it('is the shared table screen only when there is no other', () => {
    const table = at(`/campaign/${id}/tabletop-table`, true, true)
    expect(choose(table, at('/'))).toBe(1)
    expect(choose(table)).toBe(0)
  })
  it('is never a page without the app, nor one outside the base', () => {
    expect(choose(at('/privacy/', true), at('/en/terms/', true))).toBe(-1)
    expect(chooseWindow([at('/other/', true)], combat, '/rytta-dnd-app/')).toBe(-1)
  })
})

it('answers that it can show notices, which an older worker does not', () => {
  const said: unknown[] = []
  worker().ask('rytta-push?', [{ postMessage: (value: unknown) => said.push(value) }])
  expect(said).toEqual([true])
})

it('keeps what it knows of a message and drops the rest', () => {
  expect(readMessage({ ...turn, stay: [1, combat], body: 7, tag: '' })).toMatchObject({
    stay: [combat],
    body: '',
    tag: 'rytta',
    always: false,
  })
})
