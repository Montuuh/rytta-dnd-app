/**
 * RYT-264 (ADR 079): the part of `sw.js` that shows the notices and opens the screen of a touched
 * one. It stores nothing: title, words and route live in the notice itself while it is on the phone.
 *
 * - A push shows its notice, in the place of the last with the same tag. With Rytta on screen it
 *   shows none, except where the browser takes a silent push for a fault (Apple: `always`): there it
 *   is shown and closed at once. Data nobody can read is shown as a plain "Rytta", the same way.
 * - Apple does not replace by tag (WebKit bug 258922): the former one is closed first. Elsewhere the
 *   tag does it, and closing first would make a quiet notice ring again.
 * - A touch asks the page of an open window to go to the screen, because only the page knows of
 *   unsaved work, and then brings that window to the front. One that does not answer (a former
 *   build, a page still starting) is never moved: the screen opens in another one.
 *
 * The functions are plain data in, a decision out. They are written into the worker as text, so
 * each stands alone.
 */
import { appPath } from '../../src/features/push/domain/notice-path.ts'
import type { PushMessage } from '../../supabase/functions/_shared/push/types.ts'

export { appPath }

/** What the worker asks of a page; it answers `true` through the port. */
export type PageMessage = {
  type: 'rytta-open'
  path: string
  stay: string[]
  /** After this moment another window has opened: a page that wakes later must not move too. */
  until: number
}

/** The message of a push. What is not recognised becomes a plain "Rytta" that opens the app. */
export function readMessage(raw: unknown): PushMessage {
  const plain: PushMessage = {
    v: 1,
    title: 'Rytta',
    body: '',
    lang: 'es',
    tag: 'rytta',
    path: '/',
    stay: [],
    renotify: false,
    always: true,
  }
  if (typeof raw !== 'object' || raw === null) return plain
  const m = raw as Record<string, unknown>
  if (m.v !== 1 || typeof m.title !== 'string' || m.title.trim() === '') return plain
  return {
    v: 1,
    title: m.title,
    body: typeof m.body === 'string' ? m.body : '',
    lang: m.lang === 'en' ? 'en' : 'es',
    tag: typeof m.tag === 'string' && m.tag !== '' ? m.tag : plain.tag,
    path: typeof m.path === 'string' ? m.path : '/',
    stay: Array.isArray(m.stay) ? m.stay.filter((one) => typeof one === 'string').slice(0, 4) : [],
    renotify: m.renotify === true,
    // Only a clear no is a no: a shown notice is never punished, a missing one is.
    always: m.always !== false,
  }
}

/**
 * The window that comes to the front, or -1 for a new one: visible first, then one already in the
 * campaign, then the one in use. A shared table screen comes last, and a page without the app
 * (the legal texts) never, because nobody there would answer.
 */
export function chooseWindow(
  all: { url: string; visible: boolean; focused: boolean }[],
  path: string,
  base: string,
): number {
  const campaign = /^\/campaign\/[^/?]+/.exec(path)?.[0]
  let best = -1
  let most = -1
  all.forEach((one, at) => {
    const { pathname } = new URL(one.url)
    if (!pathname.startsWith(base)) return
    const route = `/${pathname.slice(base.length)}`
    if (/^\/(?:en\/)?(?:privacy|terms)(?:\/|$)|^\/en(?:\/|$)|\.html$/.test(route)) return
    const shared = /\/(?:tabletop-table|invite-table|combat\/[^/]+\/table)\/?$/.test(route)
    const near = campaign !== undefined && (route === campaign || route.startsWith(`${campaign}/`))
    const score = (shared ? 0 : 8) + (one.visible ? 4 : 0) + (near ? 2 : 0) + (one.focused ? 1 : 0)
    if (score > most) {
      most = score
      best = at
    }
  })
  return best
}

/** The listeners, for the end of the worker's script. They read its BASE. */
export function pushWorkerSource(): string {
  return `
const appPath = ${appPath.toString()}
const readMessage = ${readMessage.toString()}
const chooseWindow = ${chooseWindow.toString()}

const openWindows = () =>
  self.clients.matchAll({ type: 'window', includeUncontrolled: true }).catch(() => [])

/** Closes our notices with this tag; answers how many there were. */
const closeByTag = (tag) =>
  self.registration.getNotifications().then(
    (all) => {
      const same = all.filter((one) => one.tag === tag || (one.data && one.data.tag === tag))
      same.forEach((one) => one.close())
      return same.length
    },
    () => 0,
  )

async function showNotice(raw) {
  const m = readMessage(raw)
  const visible = (await openWindows()).some((one) => one.visibilityState === 'visible')
  if (visible && !m.always) return
  const closed = m.always ? await closeByTag(m.tag) : 0
  const options = {
    body: m.body,
    lang: m.lang,
    tag: m.tag,
    renotify: m.renotify,
    icon: BASE + 'icons/icon-192.png',
    badge: BASE + 'icons/badge-96.png',
    data: { tag: m.tag, path: appPath(m.path), stay: m.stay },
  }
  // It takes the place of one that already rang.
  if (closed > 0 && !m.renotify) options.silent = true
  await self.registration
    .showNotification(m.title, options)
    // A browser that refuses an option still has to show something.
    .catch(() => self.registration.showNotification(m.title, { body: m.body, data: options.data }))
  if (visible) await closeByTag(m.tag)
}

self.addEventListener('push', (event) => {
  let raw = null
  try {
    raw = event.data && event.data.json()
  } catch {}
  event.waitUntil(showNotice(raw))
})

/**
 * A touch lets the worker focus or open one window, once, and only for a while: about a second in
 * Firefox, longer in Chrome. So the page is asked before that turn is spent, and briefly.
 */
const ANSWER_MS = 700

/** Whether the page of this window took the message. */
const askPage = (client, message) =>
  new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(false), ANSWER_MS)
    channel.port1.onmessage = () => {
      clearTimeout(timer)
      resolve(true)
    }
    client.postMessage(message, [channel.port2])
  })

async function openScreen(path, stay) {
  const url = new URL(BASE + path.slice(1), self.location.origin).href
  const all = await openWindows()
  const at = chooseWindow(
    all.map((one) => ({
      url: one.url,
      visible: one.visibilityState === 'visible',
      focused: one.focused,
    })),
    path,
    BASE,
  )
  if (at >= 0) {
    const message = { type: 'rytta-open', path, stay, until: Date.now() + ANSWER_MS }
    try {
      if (await askPage(all[at], message)) {
        await all[at].focus()
        return
      }
    } catch {}
  }
  await self.clients.openWindow(url).catch(() => undefined)
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  event.waitUntil(openScreen(appPath(data.path), Array.isArray(data.stay) ? data.stay : []))
})
`
}
