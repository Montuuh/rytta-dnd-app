import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PushError } from '../domain/device'
import type { BrowserSubscription, DeviceBrowser } from './browser'
import {
  createDeviceStore,
  forgetPatienceMs,
  forgetWaitMs,
  greetEveryMs,
  refreshAfterMs,
} from './device-store'
import type { DeviceRepository } from './repository'
import { deviceShelf } from './shelf'

const bruna = '10000000-0000-4000-8000-000000000001'
const sael = '10000000-0000-4000-8000-000000000002'
const deviceId = '90000000-0000-4000-8000-000000000001'
const off = { turn: false, gift: false, show: false, next: false, join: false }
const onlyTurn = { ...off, turn: true }
/** The first notice turned on from a page: what the DM shows comes with it. */
const firstTurn = { ...onlyTurn, show: true }
type Call = 'config' | 'register' | 'set' | 'remove' | 'subscribe' | 'greet'

/** A browser and a server, each only as true as these tests need. */
function phone() {
  const calls: string[] = []
  const world = {
    open: true,
    key: 'key-1',
    permission: 'default' as NotificationPermission,
    answer: 'granted' as NotificationPermission,
    worker: true,
    online: true,
    subscribed: null as { key: string; at: number } | null,
    stuck: false,
    fail: {} as Partial<Record<Call, Error>>,
    refusals: 0,
    row: null as {
      id: string
      switches: typeof off
      muted_until: string | null
      at: number
    } | null,
    on: null as Parameters<DeviceBrowser['watch']>[0] | null,
  }
  let made = 0
  const subscription = (): BrowserSubscription | null => {
    const mine = world.subscribed
    if (!mine) return null
    return {
      endpoint: `https://fcm.googleapis.com/${mine.at}`,
      p256dh: 'p',
      auth: 'a',
      key: mine.key,
      async end() {
        calls.push('unsubscribe')
        if (world.stuck) throw new Error('no answer')
        if (world.subscribed === mine) world.subscribed = null
      },
    }
  }
  const hit = (name: Call) => {
    calls.push(name)
    const failure = world.fail[name]
    if (failure) throw failure
  }
  // The lock all the tabs of a browser share.
  let turn: Promise<unknown> = Promise.resolve()
  const browser: DeviceBrowser = {
    async alone(step, patience) {
      const before = turn
      let release = () => {}
      turn = Promise.all([before, new Promise<void>((resolve) => (release = resolve))])
      const tired = new Promise((resolve) => {
        if (patience !== undefined) setTimeout(resolve, patience)
      })
      await Promise.race([before, tired])
      try {
        await step()
      } finally {
        release()
      }
    },
    api: () => true,
    apple: () => null,
    permission: () => world.permission,
    ask: async () => {
      calls.push('ask')
      return (world.permission = world.answer)
    },
    ready: async () => world.worker,
    subscription: async () => subscription(),
    async subscribe(key) {
      hit('subscribe')
      world.subscribed = { key, at: ++made }
      return subscription()!
    },
    async closeNotices() {
      calls.push('close')
    },
    language: () => 'es',
    timeZone: () => 'Europe/Madrid',
    online: () => world.online,
    visible: () => true,
    watch: (on) => void (world.on = on),
  }
  const view = () => {
    const { id, switches, muted_until } = world.row!
    return { id, switches, muted_until }
  }
  const server: DeviceRepository = {
    async config() {
      hit('config')
      return { open: world.open, public_key: world.open ? world.key : null }
    },
    async register(args) {
      hit('register')
      if (world.refusals > 0) {
        world.refusals--
        throw new PushError('subscription')
      }
      if (args.subscription.vapid_public !== world.key) throw new PushError('subscription')
      const at = Number(args.subscription.endpoint.split('/').at(-1))
      if (world.row?.at !== at)
        world.row = { id: deviceId, switches: { ...off, ...args.switches }, muted_until: null, at }
      return view()
    },
    async set(_device, changes) {
      hit('set')
      if (!world.row) throw new PushError('unknown')
      world.row.switches = { ...world.row.switches, ...(changes as object) }
      return view()
    },
    async mute(_device, muted) {
      if (!world.row) throw new PushError('unknown')
      world.row.muted_until = muted ? '2027-01-07T08:00:00+00:00' : null
      return view()
    },
    async remove() {
      hit('remove')
      world.row = null
    },
    async greet() {
      hit('greet')
    },
    goodbye: () => void calls.push('goodbye'),
    forget: () => {},
  }
  const store = createDeviceStore({ browser, server, shelf: deviceShelf })
  return { world, browser, server, store, calls }
}
const settle = () => vi.advanceTimersByTimeAsync(0)
const kept = () => deviceShelf.read(bruna)
const mark = () => deviceShelf.write({ id: deviceId, switches: onlyTurn }, bruna)

/** A phone whose Player already has the turn's notices, just opened. */
async function subscribed() {
  const f = phone()
  f.world.permission = 'granted'
  f.world.subscribed = { key: 'key-1', at: 100 }
  f.world.row = { id: deviceId, switches: onlyTurn, muted_until: null, at: 100 }
  mark()
  f.store.follow(bruna)
  await settle()
  return f
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-06T22:00:00Z') })
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    key: (at: number) => [...store.keys()][at] ?? null,
    get length() {
      return store.size
    },
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('somebody without notices', () => {
  it('asks the server nothing at the opening, on coming back nor on signing out', async () => {
    const f = phone()
    f.store.follow(bruna)
    await settle()
    f.world.on!.seen()
    f.world.on!.network()
    f.world.on!.language()
    f.world.on!.left()
    await vi.advanceTimersByTimeAsync(refreshAfterMs)
    await f.store.forget()
    expect(f.calls.filter((call) => call !== 'close')).toEqual([])
    expect(localStorage.length).toBe(0)
  })
  it('asks once whether it is open when a screen offers them, also before the sign-in', async () => {
    const f = phone()
    const leave = f.store.watch('turn')
    expect(f.calls).toEqual([])
    f.store.follow(bruna)
    await settle()
    leave()
    f.store.watch('next')
    await settle()
    expect(f.calls).toEqual(['config'])
    expect(f.store.snapshot().open).toBe(true)
  })
})

describe('turning them on', () => {
  async function offered() {
    const f = phone()
    f.store.follow(bruna)
    f.store.watch('turn')
    await settle()
    f.calls.length = 0
    return f
  }
  it('asks the phone before anything else, then subscribes and registers', async () => {
    const f = await offered()
    const done = f.store.turnOn('turn')
    expect(f.calls).toEqual(['ask'])
    expect(f.store.snapshot().busy).toBe('turn')
    await done
    expect(f.calls).toEqual(['ask', 'subscribe', 'register', 'greet'])
    expect(f.store.snapshot()).toMatchObject({
      busy: null,
      failed: null,
      device: { switches: firstTurn },
    })
    expect(kept()).toEqual({ id: deviceId, switches: firstTurn })
    expect(deviceShelf.loose()).toBe(false)
  })
  it('a refusal is not an unanswered question', async () => {
    const f = await offered()
    f.world.answer = 'denied'
    await f.store.turnOn('turn')
    expect(f.store.snapshot()).toMatchObject({ permission: 'denied', failed: null, busy: null })
    f.world.answer = 'default'
    await f.store.turnOn('turn')
    expect(f.store.snapshot().failed).toEqual({ why: 'unanswered', about: 'turn' })
    expect(f.calls).not.toContain('subscribe')
  })
  it('never subscribes with a worker that cannot show a notice', async () => {
    const f = await offered()
    f.world.worker = false
    await f.store.turnOn('turn')
    expect(f.calls).toEqual(['ask'])
    expect(f.store.snapshot().failed?.why).toBe('subscribe')
  })
  it('leaves no subscription when the server does not register it', async () => {
    const f = await offered()
    f.world.fail.register = new PushError('unavailable')
    await f.store.turnOn('turn')
    expect(f.world.subscribed).toBeNull()
    expect(kept()).toBeNull()
    expect(f.store.snapshot().failed?.why).toBe('subscribe')
  })
  it('an address held with other keys is changed once for a fresh one', async () => {
    const f = await offered()
    f.world.refusals = 1
    await f.store.turnOn('turn')
    expect(f.calls.filter((call) => call === 'subscribe')).toHaveLength(2)
    expect(f.world.subscribed?.at).toBe(2)
    expect(f.store.snapshot().failed).toBeNull()
  })
  it('refused twice, it is an error and nothing stays subscribed', async () => {
    const f = await offered()
    f.world.refusals = 9
    await f.store.turnOn('turn')
    expect(f.calls.filter((call) => call === 'register')).toHaveLength(2)
    expect(f.world.subscribed).toBeNull()
    expect(f.store.snapshot().failed?.why).toBe('subscribe')
  })
  it('signing out while it registers leaves nothing subscribed', async () => {
    const f = await offered()
    let answer = () => {}
    const register = f.server.register
    f.server.register = async (args) => {
      await new Promise<void>((resolve) => (answer = resolve))
      return register(args)
    }
    const turning = f.store.turnOn('turn')
    await settle()
    expect(f.world.subscribed).not.toBeNull()
    await f.store.forget()
    expect(f.world.subscribed).toBeNull()
    expect(deviceShelf.loose()).toBe(true)
    answer()
    await turning
    expect(kept()).toBeNull()
    expect(deviceShelf.loose()).toBe(false)
    expect(f.store.snapshot()).toMatchObject({ device: null, busy: null })
  })
  it('a page closed before the server knew ends that subscription at the next opening', async () => {
    const f = phone()
    f.world.permission = 'granted'
    f.world.subscribed = { key: 'key-1', at: 7 }
    deviceShelf.setLoose(true)
    f.store.follow(bruna)
    await settle()
    expect(f.world.subscribed).toBeNull()
    expect(deviceShelf.loose()).toBe(false)
    expect(f.calls).toEqual(['unsubscribe', 'close'])
  })
  it('a second kind keeps the first', async () => {
    const f = await subscribed()
    await f.store.turnOn('next')
    expect(f.store.snapshot().device?.switches).toEqual({ ...onlyTurn, next: true })
    expect(f.calls).not.toContain('subscribe')
  })
})

describe('what the DM shows, with the first notice (RYT-266, P4 A)', () => {
  async function fresh() {
    const f = phone()
    f.store.follow(bruna)
    f.store.watch('device')
    await settle()
    return f
  }
  const switches = (f: Awaited<ReturnType<typeof fresh>>) => f.store.snapshot().device?.switches

  it.each(['turn', 'next'] as const)('comes on with the first one turned on: %s', async (kind) => {
    const f = await fresh()
    await f.store.turnOn(kind)
    expect(f.world.row?.switches).toEqual({ ...off, [kind]: true, show: true })
    expect(switches(f)).toEqual({ ...off, [kind]: true, show: true })
  })

  it('stays as chosen when the first one is turned on in Ajustes, and afterwards', async () => {
    const f = await fresh()
    await f.store.set('gift', true)
    expect(switches(f)).toEqual({ ...off, gift: true })
    await f.store.turnOn('turn')
    expect(switches(f)).toEqual({ ...off, gift: true, turn: true })
  })

  it('once: whoever turned it off keeps it off, also with every notice off', async () => {
    const f = await fresh()
    await f.store.turnOn('turn')
    await f.store.set('show', false)
    await f.store.set('turn', false)
    expect(f.world.row).toBeNull()
    await f.store.turnOn('next')
    expect(switches(f)).toEqual({ ...off, next: true })
  })

  it('once: signing out does not forget it', async () => {
    const f = await fresh()
    await f.store.turnOn('turn')
    await f.store.set('show', false)
    await f.store.forget()
    f.store.follow(bruna)
    await settle()
    await f.store.turnOn('turn')
    expect(switches(f)).toEqual(onlyTurn)
  })

  it('is for each account of the browser on its own', async () => {
    const f = await fresh()
    await f.store.turnOn('turn')
    await f.store.forget()
    f.store.follow(sael)
    await settle()
    await f.store.turnOn('turn')
    expect(switches(f)).toEqual(firstTurn)
  })

  it('a first one that failed is still the first', async () => {
    const f = await fresh()
    f.world.fail.register = new PushError('unavailable')
    await f.store.turnOn('turn')
    expect(f.store.snapshot().failed?.why).toBe('subscribe')
    delete f.world.fail.register
    await f.store.turnOn('turn')
    expect(switches(f)).toEqual(firstTurn)
  })

  it('never turns it on in a device the server already had', async () => {
    const f = await fresh()
    f.world.row = { id: deviceId, switches: { ...off, gift: true }, muted_until: null, at: 1 }
    await f.store.turnOn('turn')
    expect(switches(f)).toEqual({ ...off, gift: true, turn: true })
  })

  /** What the released web left in this browser: a mark without the switch. */
  const released = () =>
    localStorage.setItem(
      `rytta.push:${bruna}`,
      JSON.stringify({
        id: deviceId,
        switches: { turn: true, gift: false, next: false, join: false },
      }),
    )

  it('a device of the released web goes on working, with it off', async () => {
    released()
    const f = phone()
    f.world.permission = 'granted'
    f.world.subscribed = { key: 'key-1', at: 100 }
    f.world.row = { id: deviceId, switches: onlyTurn, muted_until: null, at: 100 }
    f.store.follow(bruna)
    await settle()
    expect(f.calls).toEqual(['close', 'config', 'register', 'greet'])
    expect(f.calls).not.toContain('unsubscribe')
    expect(switches(f)).toEqual(onlyTurn)
    await f.store.turnOn('next')
    expect(switches(f)).toEqual({ ...onlyTurn, next: true })
  })

  it('having had a notice there counts, though the sign-out came first', async () => {
    released()
    const f = phone()
    await f.store.forget()
    f.store.follow(bruna)
    f.store.watch('turn')
    await settle()
    await f.store.turnOn('turn')
    expect(switches(f)).toEqual(onlyTurn)
  })
})

describe('at each opening', () => {
  it('closes the notices, registers again and says it is on screen', async () => {
    const f = await subscribed()
    expect(f.calls).toEqual(['close', 'config', 'register', 'greet'])
    await vi.advanceTimersByTimeAsync(greetEveryMs)
    expect(f.calls.at(-1)).toBe('greet')
  })
  it('says goodbye once, and greets again on coming back', async () => {
    const f = await subscribed()
    f.calls.length = 0
    f.world.on!.left()
    f.world.on!.left()
    await vi.advanceTimersByTimeAsync(greetEveryMs * 3)
    expect(f.calls).toEqual(['goodbye'])
    f.world.on!.seen()
    await settle()
    expect(f.calls).toEqual(['goodbye', 'close', 'greet'])
  })
  it('registers again after twelve hours and when the language changes', async () => {
    const f = await subscribed()
    const registered = () => f.calls.filter((call) => call === 'register').length
    f.world.on!.left()
    await vi.advanceTimersByTimeAsync(refreshAfterMs + 1)
    f.world.on!.seen()
    await settle()
    expect(registered()).toBe(2)
    f.world.on!.language()
    await settle()
    expect(registered()).toBe(3)
  })
  it('changes a subscription made with another server key, without asking', async () => {
    const f = phone()
    f.world.permission = 'granted'
    f.world.subscribed = { key: 'key-0', at: 100 }
    mark()
    f.store.follow(bruna)
    await settle()
    expect(f.world.subscribed).toMatchObject({ key: 'key-1' })
    expect(f.calls).not.toContain('ask')
    expect(f.store.snapshot().device?.switches).toEqual(onlyTurn)
  })
  it('a permission taken away removes the device', async () => {
    const f = await subscribed()
    f.world.permission = 'denied'
    f.world.on!.seen()
    await settle()
    expect(f.world.row).toBeNull()
    expect(kept()).toBeNull()
    expect(f.store.snapshot()).toMatchObject({ device: null, permission: 'denied' })
  })
  it('a browser that wants a tap gets the offer back', async () => {
    const f = phone()
    f.world.permission = 'granted'
    f.world.fail.subscribe = new DOMException('gesture', 'NotAllowedError')
    mark()
    f.store.follow(bruna)
    await settle()
    expect(kept()).toBeNull()
    expect(f.store.snapshot().device).toBeNull()
  })
  it('without signal keeps what it knew, and registers when it returns', async () => {
    const f = phone()
    f.world.permission = 'granted'
    f.world.online = false
    f.world.subscribed = { key: 'key-1', at: 1 }
    f.world.fail.config = new Error('offline')
    mark()
    f.store.follow(bruna)
    await settle()
    expect(f.store.snapshot()).toMatchObject({
      open: true,
      online: false,
      device: { switches: onlyTurn },
    })
    expect(f.world.subscribed).not.toBeNull()
    f.world.fail = {}
    f.world.online = true
    f.world.on!.network()
    await settle()
    expect(f.calls).toContain('register')
  })
  it('refused twice at the opening, it says so and nothing stays subscribed', async () => {
    const f = phone()
    f.world.permission = 'granted'
    f.world.refusals = 9
    f.world.subscribed = { key: 'key-1', at: 1 }
    mark()
    f.store.follow(bruna)
    await settle()
    expect(f.world.subscribed).toBeNull()
    expect(f.store.snapshot()).toMatchObject({ device: null, failed: { why: 'subscribe' } })
  })
  it('a device the server let go is registered again, once', async () => {
    const f = await subscribed()
    f.world.fail.greet = new PushError('unknown')
    f.calls.length = 0
    await vi.advanceTimersByTimeAsync(greetEveryMs * 4)
    expect(f.calls.filter((call) => call === 'register')).toHaveLength(1)
  })
})

describe('the switches and the silence', () => {
  it('turning off the last one removes the device and the subscription', async () => {
    const f = await subscribed()
    await f.store.set('gift', true)
    await f.store.set('turn', false)
    expect(f.world.row?.switches).toEqual({ ...off, gift: true })
    await f.store.set('gift', false)
    expect(f.world.row).toBeNull()
    expect(f.world.subscribed).toBeNull()
    expect(kept()).toBeNull()
  })
  it('a change that is not saved changes nothing', async () => {
    const f = await subscribed()
    f.world.fail.set = new PushError('unavailable')
    await f.store.set('gift', true)
    expect(f.store.snapshot()).toMatchObject({
      failed: { why: 'save', about: 'gift' },
      device: { switches: onlyTurn },
    })
  })
  it('closed meanwhile, everything is hidden', async () => {
    const f = await subscribed()
    f.world.fail.set = new PushError('closed')
    await f.store.set('gift', true)
    expect(f.store.snapshot()).toMatchObject({ open: false, failed: null })
  })
  it('the silence ends by itself on screen', async () => {
    const f = await subscribed()
    await f.store.mute(true)
    const seen = vi.fn()
    f.store.subscribe(seen)
    await vi.advanceTimersByTimeAsync(10 * 60 * 60 * 1000 + 100)
    expect(f.store.snapshot().now).toBeGreaterThan(Date.parse('2027-01-07T08:00:00Z'))
    expect(seen).toHaveBeenCalled()
  })
})

describe('signing out', () => {
  it('unsubscribes and closes the notices, also without signal', async () => {
    const f = await subscribed()
    f.calls.length = 0
    f.world.online = false
    await f.store.forget()
    expect(f.calls).toEqual(['unsubscribe', 'close'])
    expect(f.world.subscribed).toBeNull()
    // Nothing of the device; only that this account has had notices here (P4 A, once).
    expect(kept()).toBeNull()
    expect([localStorage.length, localStorage.key(0)]).toEqual([1, `rytta.push.had:${bruna}`])
    await vi.advanceTimersByTimeAsync(greetEveryMs * 2)
    expect(f.calls).not.toContain('greet')
  })
  it('waits two seconds at most, and tries again at the next opening', async () => {
    const f = await subscribed()
    f.browser.subscription = () => new Promise(() => {})
    const done = vi.fn()
    void f.store.forget().then(done)
    await vi.advanceTimersByTimeAsync(forgetWaitMs - 1)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toHaveBeenCalled()
    expect(deviceShelf.loose()).toBe(true)
  })
  it('never throws, and a browser that does not let go is asked again', async () => {
    const f = await subscribed()
    f.world.stuck = true
    await f.store.forget()
    expect(deviceShelf.loose()).toBe(true)
    f.world.stuck = false
    f.store.follow(sael)
    await settle()
    expect(f.world.subscribed).toBeNull()
  })
})

describe('another account on a browser nobody signed out of', () => {
  it.each([
    ['with the mark of the former one', false],
    ['with its storage cleared', true],
  ])('takes the subscription away before anything else, %s', async (_name, cleared) => {
    const f = phone()
    f.world.permission = 'granted'
    f.world.subscribed = { key: 'key-1', at: 100 }
    if (!cleared) mark()
    f.store.follow(sael)
    await settle()
    expect(f.world.subscribed).toBeNull()
    expect(kept()).toBeNull()
    expect(f.calls).toEqual(['unsubscribe', 'close'])
    expect(f.store.snapshot().device).toBeNull()
  })
  it('also when the account changes with the page open', async () => {
    const f = await subscribed()
    f.store.follow(sael)
    await settle()
    expect(f.world.subscribed).toBeNull()
    expect(f.store.snapshot().device).toBeNull()
  })
})

describe('two tabs of one browser', () => {
  /** The first tab has subscribed and waits for the server; `answer` lets it register. */
  async function registering() {
    const f = phone()
    f.store.follow(bruna)
    f.store.watch('turn')
    await settle()
    let answer = () => {}
    const register = f.server.register
    f.server.register = async (args) => {
      await new Promise<void>((resolve) => (answer = resolve))
      f.server.register = register
      return register(args)
    }
    const turning = f.store.turnOn('turn')
    await settle()
    expect(f.world.subscribed).not.toBeNull()
    const second = createDeviceStore({ browser: f.browser, server: f.server, shelf: deviceShelf })
    return { ...f, turning, second, answer: () => answer() }
  }
  it('one that opens while the other registers leaves its subscription, and has it too', async () => {
    const f = await registering()
    f.second.follow(bruna)
    await settle()
    expect(f.world.subscribed).not.toBeNull()
    f.answer()
    await f.turning
    await settle()
    expect(f.world.subscribed).not.toBeNull()
    expect(f.calls).not.toContain('unsubscribe')
    expect(kept()).toEqual({ id: deviceId, switches: firstTurn })
    for (const tab of [f.store, f.second])
      expect(tab.snapshot()).toMatchObject({ open: true, device: { switches: firstTurn } })
  })
  it('signing out does not wait for the other beyond its two seconds', async () => {
    const f = await registering()
    const done = vi.fn()
    void f.second.forget().then(done)
    await settle()
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(forgetPatienceMs)
    expect(done).toHaveBeenCalled()
    expect(f.world.subscribed).toBeNull()
  })
  it('the question of the phone, left open in one, holds nothing in the other', async () => {
    const f = phone()
    f.store.follow(bruna)
    f.store.watch('turn')
    await settle()
    f.browser.ask = () => new Promise(() => {})
    void f.store.turnOn('turn')
    f.world.subscribed = { key: 'key-1', at: 100 }
    const second = createDeviceStore({ browser: f.browser, server: f.server, shelf: deviceShelf })
    second.follow(sael)
    await settle()
    expect(f.world.subscribed).toBeNull()
  })
})
