import type { NoticeSwitch, PushDevice } from '@/shared/api/push-functions'
import { PushError, type PushMark } from '../domain/device'
import type { PushFacts } from '../domain/state'
import type { BrowserSubscription, DeviceBrowser } from './browser'
import type { DeviceRepository } from './repository'
import type { DeviceShelf } from './shelf'

/** Said again while Rytta is in front; the server counts each time for 45 s. */
export const greetEveryMs = 30_000
/** A device kept open is registered again on coming back to it after this long. */
export const refreshAfterMs = 12 * 60 * 60 * 1000
/** Signing out never waits longer than this for the browser. */
export const forgetWaitMs = 2000

/**
 * RYT-266 (P4 A): comes on together with the first notice somebody turns on from a page (a fight,
 * the next session), once. Ajustes turns it off, and then it stays off.
 */
export const comesWithFirst = 'show' satisfies NoticeSwitch

type Subject = NoticeSwitch | 'device'
export type DeviceSnapshot = Omit<PushFacts, 'busy' | 'failed'> & {
  busy: Subject | null
  failed: { why: NonNullable<PushFacts['failed']>; about: Subject } | null
}

/** What of it another tab's work may take before signing out goes ahead. */
export const forgetPatienceMs = 1000

/** Signed out, or another account, while something was on its way. */
class Superseded extends Error {}

/**
 * This browser's notices: one subscription, one device of the server, one account at a time. It
 * lives outside React because the phone's question must be the first thing after the tap, and
 * because signing out has to end it whatever is on screen.
 *
 * Two promises rule it: no subscription is left that the server does not know, and none survives a
 * sign-out. A flag on the device (`loose`) goes up before a subscription may be nobody's and comes
 * down once it is known or ended, so a page closed half way settles it at the next opening.
 */
export function createDeviceStore({
  browser,
  server,
  shelf,
}: {
  browser: DeviceBrowser
  server: DeviceRepository
  shelf: DeviceShelf
}) {
  const quiet = (): DeviceSnapshot => ({
    open: null,
    api: browser.api(),
    apple: browser.apple(),
    permission: browser.permission(),
    device: null,
    online: browser.online(),
    now: Date.now(),
    busy: null,
    failed: null,
  })
  let snapshot: DeviceSnapshot | undefined
  const listeners = new Set<() => void>()
  let owner: string | null = null
  /** Rises when the account goes: whatever began before has nothing more to do here. */
  let epoch = 0
  let key: string | null = null
  let asked: Promise<void> | null = null
  let interested = 0
  let watching = false
  let syncedAt: number | null = null
  let working = 0
  /** This tab has the subscription they all share to itself. */
  let holding = false
  let greeting: ReturnType<typeof setInterval> | undefined
  let unmute: ReturnType<typeof setTimeout> | undefined
  let recovered = false
  let line: Promise<unknown> = Promise.resolve()

  const current = () => (snapshot ??= quiet())
  function publish(change: Partial<DeviceSnapshot>) {
    snapshot = { ...current(), ...change, now: Date.now() }
    clearTimeout(unmute)
    const muted = snapshot.device?.muted_until
    const left = muted ? Date.parse(muted) - snapshot.now : 0
    if (left > 0) unmute = setTimeout(() => publish({}), Math.min(left + 50, 2 ** 31 - 1))
    for (const listener of listeners) listener()
  }

  /** One change at a time: two at once could each undo the other's subscription. */
  function inLine(step: (mine: () => void) => Promise<void>) {
    const began = epoch
    const mine = () => {
      if (began !== epoch) throw new Superseded()
    }
    const run = line.then(async () => {
      if (began !== epoch) return
      working++
      try {
        await step(mine)
      } catch (error) {
        if (!(error instanceof Superseded)) throw error
      } finally {
        working--
      }
    })
    line = run.catch(() => {})
    return run
  }

  /**
   * For whatever reads or changes the subscription and its mark: another tab may be half way.
   * What was read before the wait is old by now. Never one inside another.
   */
  const alone = (mine: () => void, step: () => Promise<void>) =>
    browser.alone(async () => {
      mine()
      holding = true
      try {
        await step()
      } finally {
        holding = false
      }
    })

  function loadConfig(): Promise<void> {
    if (!owner) return Promise.resolve()
    const began = epoch
    asked ??= server.config().then(
      (config) => {
        if (began !== epoch) return
        key = config.public_key
        publish({ open: config.open && key !== null })
      },
      () => {
        if (began === epoch) asked = null
      },
    )
    return asked
  }

  // Presence ------------------------------------------------------------------------------------
  function greet() {
    const device = current().device
    if (!device) return
    void server
      .greet(device.id, () => greeting !== undefined)
      .catch((error: unknown) => {
        // The server let it go (the eleventh device, a long absence): asked for again, once.
        if (!(error instanceof PushError) || error.reason !== 'unknown' || recovered) return
        recovered = true
        refresh()
      })
  }
  function comeForward() {
    const { device, open } = current()
    if (greeting !== undefined || !device || open !== true || !browser.visible()) return
    greeting = setInterval(greet, greetEveryMs)
    greet()
  }
  function stepBack(say = true) {
    if (greeting === undefined) return
    clearInterval(greeting)
    greeting = undefined
    const device = current().device
    if (say && device) server.goodbye(device.id)
  }

  // The subscription ----------------------------------------------------------------------------
  async function letGo(subscription: BrowserSubscription | null) {
    shelf.setLoose(true)
    try {
      await subscription?.end()
      shelf.setLoose(false)
    } catch {
      // The flag stays up: the next opening tries again.
    }
  }

  /** Subscribes if it has to and registers. Throws without leaving a subscription of nobody's. */
  async function connect(switches: PushMark['switches'], mine: () => void): Promise<PushDevice> {
    const user = owner!
    for (let last = false; ; last = true) {
      if (!key) throw new PushError('unavailable')
      let subscription = await browser.subscription()
      mine()
      let known = shelf.read(user) !== null && !shelf.loose()
      if (!subscription || (subscription.key !== null && subscription.key !== key)) {
        if (!(await browser.ready())) throw new PushError('worker')
        mine()
        if (subscription) await letGo(subscription)
        mine()
        shelf.setLoose(true)
        known = false
        try {
          subscription = await browser.subscribe(key)
        } catch (error) {
          shelf.setLoose(false)
          throw error
        }
      }
      try {
        mine()
        const { endpoint, p256dh, auth } = subscription
        const device = await server.register({
          subscription: { endpoint, p256dh, auth, vapid_public: key },
          language: browser.language(),
          time_zone: browser.timeZone(),
          switches,
        })
        mine()
        keep(device)
        shelf.setLoose(false)
        return device
      } catch (error) {
        const refused = error instanceof PushError && error.reason === 'subscription'
        if (!known || refused || error instanceof Superseded) await letGo(subscription)
        mine()
        if (!refused || last) throw error
        // Made with a key that is no longer the server's, or registered with others: once more.
        asked = null
        await loadConfig()
        mine()
      }
    }
  }
  function keep(device: PushDevice) {
    shelf.write(device, owner!)
    syncedAt = Date.now()
    publish({ device })
    comeForward()
  }
  /** Nothing of this device is left here: not the mark, the subscription nor a notice. */
  async function drop() {
    const user = owner!
    stepBack(false)
    shelf.clear(user)
    publish({ device: null })
    await letGo(await browser.subscription().catch(() => null))
    await browser.closeNotices().catch(() => {})
  }

  /** At each opening, for whoever has notices here. Nobody else reaches the server. */
  async function sync(mine: () => void) {
    const mark = shelf.read(owner!)
    if (!mark || !current().api) return
    const permission = browser.permission()
    publish({ permission })
    if (permission !== 'granted') {
      stepBack(false)
      publish({ device: null })
      // Without signal the mark stays, and the next opening tells the server.
      await server.remove(mark.id)
      mine()
      return drop()
    }
    // A former attempt that did not end.
    if (shelf.loose()) await letGo(await browser.subscription())
    mine()
    await loadConfig()
    mine()
    if (current().open === false) return stepBack(false)
    if (!key) return
    try {
      await connect(mark.switches, mine)
    } catch (error) {
      if (error instanceof Superseded) throw error
      const reason = error instanceof PushError ? error.reason : null
      if (reason === 'closed') {
        stepBack(false)
        return publish({ open: false })
      }
      // This browser wants a tap, or its service is not one of ours: the offer comes back.
      const gesture = error instanceof DOMException && error.name === 'NotAllowedError'
      if (reason === 'service' || reason === 'subscription' || gesture) await drop()
      // Refused twice, the second with a new address: it is said, not left as if it were on.
      if (reason === 'subscription') publish({ failed: { why: 'subscribe', about: 'device' } })
    }
  }

  /** What every change of the person's shares: the wait, the reason it failed, what is gone. */
  function change(
    about: Subject,
    step: (mine: () => void) => Promise<void>,
    why: 'subscribe' | 'save',
  ) {
    publish({ busy: about, failed: null })
    return inLine(async (mine) => {
      try {
        await step(mine)
        mine()
        publish({ busy: null })
      } catch (error) {
        mine()
        const closed = error instanceof PushError && error.reason === 'closed'
        if (closed) {
          stepBack(false)
          publish({ open: false, busy: null })
        } else publish({ busy: null, failed: { why, about } })
      }
    })
  }

  /** `along`: what a first notice brings with it, for who did not come to choose. */
  function turnOn(kind: NoticeSwitch, along: NoticeSwitch | null): Promise<void> {
    if (!current().api || !owner || current().busy) return Promise.resolve()
    // Before anything else: Safari and Firefox only ask straight from the tap.
    const answer = browser.ask()
    const user = owner
    return change(
      kind,
      async (mine) => {
        const permission = await answer.catch(() => browser.permission())
        mine()
        publish({ permission })
        if (permission === 'denied') return
        if (permission !== 'granted') return publish({ failed: { why: 'unanswered', about: kind } })
        await loadConfig()
        mine()
        if (current().open === false) return
        return alone(mine, async () => {
          const switches = {
            turn: false,
            gift: false,
            show: false,
            next: false,
            join: false,
            ...shelf.read(user)?.switches,
          }
          if (along && !shelf.had(user)) switches[along] = true
          let device = await connect({ ...switches, [kind]: true }, mine)
          // The server reads the switches of a new device only.
          if (!device.switches[kind]) {
            device = await server.set(device.id, { [kind]: true })
            mine()
            keep(device)
          }
        })
      },
      'subscribe',
    )
  }

  /** Runs on the device the server has; when it is gone, registers it again as it should be. */
  async function onDevice(
    call: (id: string) => Promise<PushDevice>,
    switches: PushMark['switches'],
    mine: () => void,
  ) {
    const { device } = current()
    if (!device) return
    let next: PushDevice
    try {
      next = await call(device.id)
    } catch (error) {
      if (!(error instanceof PushError) || error.reason !== 'unknown') throw error
      mine()
      await loadConfig()
      mine()
      next = await call((await connect(switches, mine)).id)
    }
    mine()
    keep(next)
  }

  function set(kind: NoticeSwitch, on: boolean): Promise<void> {
    const { device, permission, busy } = current()
    if (on && (!device || permission !== 'granted')) return turnOn(kind, null)
    if (!device || !owner || busy) return Promise.resolve()
    return change(
      kind,
      (mine) =>
        alone(mine, async () => {
          const switches = { ...current().device!.switches, [kind]: on }
          if (Object.values(switches).some(Boolean))
            return onDevice((id) => server.set(id, { [kind]: on }), switches, mine)
          await server.remove(current().device!.id)
          mine()
          await drop()
        }),
      'save',
    )
  }

  function mute(on: boolean): Promise<void> {
    const { device, busy } = current()
    if (!device || !owner || busy) return Promise.resolve()
    return change(
      'device',
      (mine) =>
        alone(mine, () => onDevice((id) => server.mute(id, on), current().device!.switches, mine)),
      'save',
    )
  }

  /**
   * A subscription this account has no mark for is taken away: whoever had it may never have signed
   * out (an expired page, a cleared token), their session may still be alive on the server, and
   * their notices must not reach the person who is here now. Nothing of it asks the server.
   */
  function disown(user: string) {
    if (!current().api) return
    void inLine((mine) =>
      alone(mine, async () => {
        // Another tab of this account has just turned them on: they are this one's too.
        if (shelf.read(user) && !shelf.others(user)) return sync(mine)
        const subscription = await browser.subscription()
        if (subscription || shelf.loose()) await letGo(subscription)
        if (subscription || shelf.others(user)) await browser.closeNotices()
        shelf.clearOthers(user)
      }),
    ).catch(() => {})
  }

  // The life of the page --------------------------------------------------------------------------
  function refresh() {
    void inLine((mine) => alone(mine, () => sync(mine))).catch(() => {})
  }
  function startWatching() {
    if (watching) return
    watching = true
    browser.watch({
      seen() {
        if (!owner) return
        publish({ permission: browser.permission(), online: browser.online() })
        if (!shelf.read(owner)) {
          // The browser did not let the former one go: again.
          if (shelf.loose() && working === 0) disown(owner)
          return
        }
        void browser.closeNotices().catch(() => {})
        comeForward()
        const old = syncedAt === null || Date.now() - syncedAt > refreshAfterMs
        if (old || current().permission !== 'granted') refresh()
      },
      left: () => stepBack(),
      network() {
        if (!owner) return
        publish({ online: browser.online() })
        if (!current().online) return
        if (interested > 0 && !key) void loadConfig()
        if (syncedAt === null && shelf.read(owner)) refresh()
      },
      language() {
        if (owner && current().device) refresh()
      },
    })
  }

  function reset(next: string | null) {
    stepBack(false)
    epoch++
    owner = next
    key = null
    asked = null
    syncedAt = null
    recovered = false
    publish(quiet())
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    snapshot: current,
    /** From the line of a page. Ajustes goes through `set`. */
    turnOn: (kind: NoticeSwitch) => turnOn(kind, comesWithFirst),
    set,
    mute,
    /** Whoever is signed in here; null while nobody is. */
    follow(user: string | null) {
      if (user === owner) return
      reset(user)
      if (!user) return
      startWatching()
      const mark = shelf.read(user)
      // Before anything of this account: what the browser holds may be another person's.
      if (!mark || shelf.others(user)) disown(user)
      if (mark && current().api) {
        // It was open when this was kept, and it is what there is to show without signal.
        publish({ open: true, device: { ...mark, muted_until: null } })
        if (browser.visible()) void browser.closeNotices().catch(() => {})
        refresh()
      }
      if (interested > 0) void loadConfig()
    },
    /** A screen that offers notices is on: only then somebody without them asks the server. */
    watch(about: Subject) {
      const { api, apple, permission } = current()
      // An offer that would draw nothing needs no answer; Ajustes says why there is none.
      const needs = about === 'device' || apple === 'browser' || (api && permission !== 'denied')
      if (needs) {
        interested++
        void loadConfig()
      }
      return () => {
        if (needs) interested--
        const { failed } = current()
        if (failed && (about === 'device' || failed.about === about)) publish({ failed: null })
      }
    },
    /** On signing out: the subscription and the notices go. At most 2 s, and it never throws. */
    async forget(): Promise<void> {
      const pending = working > 0
      reset(null)
      server.forget()
      if (!current().api) return
      if (shelf.others() || pending) shelf.setLoose(true)
      shelf.clearOthers()
      const end = async () => {
        const subscription = await browser.subscription()
        if (subscription || shelf.loose()) {
          await letGo(subscription)
          // One still on its way ends its own subscription; until then the flag stays up.
          if (working > 0) shelf.setLoose(true)
        }
        await browser.closeNotices()
      }
      // What this tab has half way ends by itself, now that nobody is signed in.
      const away = (holding ? end() : browser.alone(end, forgetPatienceMs)).catch(() => {})
      await Promise.race([away, new Promise((resolve) => setTimeout(resolve, forgetWaitMs))])
    },
  }
}
