import type { Page } from '@playwright/test'

/**
 * RYT-264 SDK contract fixture: the notices of this browser, as the six functions of
 * push-functions.ts answer them, and a phone that can be asked. TEST DATA with invented names.
 * Who may do what is verified in tests/database/notices.test.ts.
 *
 * identity.ts hands the functions to `noticesRpc`: without a server on the page they are closed, so
 * every other spec sees the app as before and nothing is offered.
 */

type Respond = (data: unknown, status?: number) => Promise<void>
const methods = [
  'get_push_config',
  'register_push_device',
  'set_push_device',
  'mute_push_device',
  'remove_push_device',
  'push_presence',
] as const
type Method = (typeof methods)[number]
export const noticesMethods: ReadonlySet<string> = new Set(methods)

const kinds = ['turn', 'gift', 'show', 'next', 'join'] as const
type Kind = (typeof kinds)[number]
type Device = {
  id: string
  user: string
  endpoint: string
  switches: Record<Kind, boolean>
  muted_until: string | null
}
const refusal = (message: string) => ({
  status: 400,
  data: { code: 'P0001', message, details: null, hint: null },
})

/** A key as the server gives it: 65 bytes, 87 characters. */
export const noticesKey = `B${'A'.repeat(86)}`
export const mutedUntil = '2099-01-07T08:00:00+00:00'

export type NoticesOptions = {
  open?: boolean
  /** What the phone answers to its question. */
  answer?: NotificationPermission
  /** What it had answered before the page opened. */
  permission?: NotificationPermission
  /** An iPhone: in the browser it has none of the APIs; an old one has none installed either. */
  apple?: 'browser' | 'installed' | 'old'
  /** Whether the browser knows Web Push at all. */
  supported?: boolean
}

export function noticesServer(options: NoticesOptions = {}) {
  const devices: Device[] = []
  const calls: { method: string; body: Record<string, unknown> }[] = []
  const failing = new Map<string, string>()
  const waits = new Map<string, Promise<void>>()
  let count = 0
  const view = ({ id, switches, muted_until }: Device) => ({ id, switches, muted_until })
  const server = {
    open: options.open ?? true,
    options,
    devices,
    calls,
    /** Makes a function refuse until `mend`. */
    fail: (method: Method, message = 'Unavailable') => void failing.set(method, message),
    mend: () => failing.clear(),
    /** Holds the answers of a function; the returned function lets them go. */
    hold(method: Method) {
      let release = () => {}
      waits.set(method, new Promise<void>((resolve) => (release = resolve)))
      return () => {
        waits.delete(method)
        release()
      }
    },
    waiting: (method: string) => waits.get(method),
    of: (method: Method) => calls.filter((call) => call.method === method),
    handle(method: Method, body: Record<string, unknown>, actor: string) {
      calls.push({ method, body })
      const failure = failing.get(method)
      if (failure) return refusal(failure)
      if (method === 'get_push_config')
        return {
          status: 200,
          data: { open: server.open, public_key: server.open ? noticesKey : null },
        }
      if (method === 'register_push_device') {
        if (!server.open) return refusal('Closed')
        const subscription = body.subscription as { endpoint: string; vapid_public: string }
        if (subscription.vapid_public !== noticesKey) return refusal('Invalid subscription')
        let device = devices.find((one) => one.endpoint === subscription.endpoint)
        if (!device) {
          device = {
            id: `90000000-0000-4000-8000-${String(++count).padStart(12, '0')}`,
            user: '',
            endpoint: subscription.endpoint,
            switches: { turn: false, gift: false, show: false, next: false, join: false },
            muted_until: null,
          }
          devices.push(device)
        }
        if (device.user !== actor) {
          const wanted = body.switches as Partial<Record<Kind, boolean>>
          for (const kind of kinds) device.switches[kind] = wanted[kind] ?? false
          device.muted_until = null
          device.user = actor
        }
        return { status: 200, data: view(device) }
      }
      const device = devices.find((one) => one.id === body.device && one.user === actor)
      if (method === 'remove_push_device' || method === 'push_presence') {
        if (!device) return refusal('Unknown device')
        if (method === 'remove_push_device') devices.splice(devices.indexOf(device), 1)
        return { status: 200, data: null }
      }
      if (!server.open) return refusal('Closed')
      if (!device) return refusal('Unknown device')
      if (method === 'mute_push_device') device.muted_until = body.muted ? mutedUntil : null
      else {
        const changes = body.changes as Partial<Record<Kind, boolean>>
        for (const kind of kinds) device.switches[kind] = changes[kind] ?? device.switches[kind]
      }
      return { status: 200, data: view(device) }
    },
  }
  return server
}
export type NoticesServer = ReturnType<typeof noticesServer>

const servers = new WeakMap<Page, NoticesServer>()

/**
 * Puts the server and a phone on the page; call it before the first `goto`. The phone is a
 * stand-in for Notification, PushManager and the worker's registration: a subscription lives in
 * localStorage (`test.push.*`), so it outlasts a reload as a real one does.
 */
export async function installNotices(page: Page, server: NoticesServer) {
  servers.set(page, server)
  await page.addInitScript(
    ({ answer, permission, apple, supported, key }) => {
      const store = window.localStorage
      if (store.getItem('test.push.permission') === null)
        store.setItem('test.push.permission', permission)
      if (apple) {
        Object.defineProperty(navigator, 'userAgent', {
          get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15',
        })
        Object.defineProperty(navigator, 'standalone', { get: () => apple !== 'browser' })
      }
      if (!supported || apple === 'browser' || apple === 'old') {
        Reflect.deleteProperty(window, 'PushManager')
        Reflect.deleteProperty(window, 'Notification')
        return
      }
      const bytes = (text: string) =>
        Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
          c.charCodeAt(0),
        ).buffer
      class PhoneNotification {
        static get permission() {
          return store.getItem('test.push.permission')
        }
        static requestPermission() {
          store.setItem('test.push.asked', String(Number(store.getItem('test.push.asked')) + 1))
          if (PhoneNotification.permission === 'default')
            store.setItem('test.push.permission', answer)
          return Promise.resolve(PhoneNotification.permission)
        }
      }
      const subscription = () => {
        const endpoint = store.getItem('test.push.endpoint')
        return endpoint
          ? {
              endpoint,
              options: { userVisibleOnly: true, applicationServerKey: bytes(key) },
              getKey: (name: string) => new Uint8Array(name === 'auth' ? 16 : 65).buffer,
              unsubscribe: () => {
                store.removeItem('test.push.endpoint')
                return Promise.resolve(true)
              },
            }
          : null
      }
      const registration = {
        active: {
          // The worker of this build knows the question.
          postMessage: (message: unknown, ports?: MessagePort[]) => {
            if (message === 'rytta-push?') ports?.[0]?.postMessage(true)
          },
        },
        pushManager: {
          getSubscription: () => Promise.resolve(subscription()),
          subscribe: () => {
            const count = Number(store.getItem('test.push.count')) + 1
            store.setItem('test.push.count', String(count))
            store.setItem('test.push.endpoint', `https://fcm.googleapis.com/fcm/send/${count}`)
            return Promise.resolve(subscription())
          },
        },
        getNotifications: () => Promise.resolve([]),
        update: () => Promise.resolve(),
      }
      const container = Object.assign(new EventTarget(), {
        controller: registration.active,
        ready: Promise.resolve(registration),
        register: () => Promise.resolve(registration),
        getRegistration: () => Promise.resolve(registration),
        getRegistrations: () => Promise.resolve([]),
      })
      const put = (target: object, name: string, value: unknown) =>
        Object.defineProperty(target, name, { configurable: true, get: () => value })
      put(navigator, 'serviceWorker', container)
      put(window, 'Notification', PhoneNotification)
      put(window, 'PushManager', class {})
    },
    {
      answer: server.options.answer ?? 'granted',
      permission: server.options.permission ?? 'default',
      apple: server.options.apple ?? null,
      supported: server.options.supported ?? true,
      key: noticesKey,
    },
  )
}

/** What the browser itself holds, whatever the app says. */
export const phoneState = (page: Page) =>
  page.evaluate(() => ({
    subscribed: localStorage.getItem('test.push.endpoint') !== null,
    asked: Number(localStorage.getItem('test.push.asked')),
    permission: localStorage.getItem('test.push.permission'),
  }))

/** The hook identity.ts calls for the six functions. */
export async function noticesRpc(
  page: Page,
  method: string,
  body: Record<string, unknown>,
  actor: string,
  respond: Respond,
) {
  const server = servers.get(page)
  if (!server)
    return method === 'get_push_config'
      ? respond({ open: false, public_key: null })
      : respond(refusal('Closed').data, 400)
  await server.waiting(method)
  const reply = server.handle(method as Method, body, actor)
  return respond(reply.data, reply.status)
}
