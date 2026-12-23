import { i18n, normalizeLanguage } from '@/shared/i18n'
import { activateNewerShell, askShell } from '@/shared/lib/offline-shell'
import { appleDevice, fromBase64Url, toBase64Url } from '../domain/device'

/** A subscription of this browser, as the server wants it. */
export type BrowserSubscription = {
  endpoint: string
  p256dh: string
  auth: string
  /** The server key it was made with; null when the browser does not say. */
  key: string | null
  end(): Promise<void>
}

const question = 'rytta-push?'
const registration = async () =>
  (await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)) ?? null

function read(subscription: PushSubscription): BrowserSubscription {
  const part = (name: PushEncryptionKeyName) =>
    toBase64Url(subscription.getKey(name) ?? new Uint8Array())
  const key = subscription.options?.applicationServerKey
  return {
    endpoint: subscription.endpoint,
    p256dh: part('p256dh'),
    auth: part('auth'),
    key: key ? toBase64Url(key) : null,
    end: async () => void (await subscription.unsubscribe()),
  }
}

/** Closes the notice with this tag, if the phone still has it. Never throws. */
export async function closeNotice(tag: string): Promise<void> {
  try {
    for (const notice of (await (await registration())?.getNotifications({ tag })) ?? [])
      notice.close()
  } catch {
    // Without a worker there is no notice of ours.
  }
}

/** Everything the notices need of the browser; the rest of the feature is testable without one. */
export const deviceBrowser = {
  api: () =>
    import.meta.env.PROD &&
    'Notification' in window &&
    'PushManager' in window &&
    'serviceWorker' in navigator,
  apple: () =>
    appleDevice({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
      standalone:
        (navigator as { standalone?: boolean }).standalone === true ||
        window.matchMedia('(display-mode: standalone)').matches,
    }),
  permission: (): NotificationPermission =>
    'Notification' in window ? Notification.permission : 'default',
  /** Straight from the tap: Safari and Firefox refuse the question once anything was awaited. */
  ask: () => Notification.requestPermission(),
  /**
   * Whether the worker that runs shows notices. One of a former build would let a push pass in
   * silence, which browsers punish, so a newer one is asked to take over first.
   */
  async ready() {
    if (await askShell(question)) return true
    await activateNewerShell()
    return askShell(question)
  },
  async subscription() {
    const current = await (await registration())?.pushManager.getSubscription()
    return current ? read(current) : null
  },
  async subscribe(key: string) {
    const worker = await registration()
    if (!worker) throw new Error('No worker')
    return read(
      await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: fromBase64Url(key),
      }),
    )
  },
  async closeNotices() {
    for (const notice of (await (await registration())?.getNotifications()) ?? []) notice.close()
  },
  /**
   * Runs `step` while no other tab touches the subscription they share; without locks, at once.
   * With `patience`, waits that long for the others and then goes ahead.
   */
  async alone(step: () => Promise<void>, patience?: number): Promise<void> {
    if (!('locks' in navigator)) return step()
    let began = false
    try {
      const signal = patience === undefined ? undefined : AbortSignal.timeout(patience)
      await navigator.locks.request('rytta-push', signal ? { signal } : {}, () => {
        began = true
        return step()
      })
    } catch (error) {
      if (began) throw error
      await step()
    }
  },
  language: () => normalizeLanguage(i18n.language),
  timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Etc/UTC',
  online: () => navigator.onLine !== false,
  visible: () => document.visibilityState === 'visible',
  /** Follows the browser for as long as the page lives. */
  watch(on: { seen(): void; left(): void; network(): void; language(): void }) {
    document.addEventListener('visibilitychange', () =>
      document.visibilityState === 'visible' ? on.seen() : on.left(),
    )
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) on.seen()
    })
    window.addEventListener('pagehide', on.left)
    window.addEventListener('online', on.network)
    window.addEventListener('offline', on.network)
    i18n.on('languageChanged', on.language)
  },
}
export type DeviceBrowser = typeof deviceBrowser
