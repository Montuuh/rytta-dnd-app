import { appPath, staysOn } from '../domain/notice-path'

/**
 * A touched notice reaches the open window as a message of the worker (scripts/lib/push-worker.mts).
 * The answer goes back at once: without it the worker opens another window. `go` gets the route,
 * already checked, unless the page is where it has to be.
 */
export function followNoticeTaps(here: () => string | null, go: (route: string) => void) {
  if (!('serviceWorker' in navigator)) return () => {}
  if (!listening) {
    listening = true
    document.addEventListener('input', onInput, true)
  }
  const onMessage = (event: MessageEvent<unknown>) => {
    const data = event.data as {
      type?: unknown
      path?: unknown
      stay?: unknown
      until?: unknown
    } | null
    if (data?.type !== 'rytta-open') return
    // Woken too late: the worker has already opened another window.
    if (typeof data.until === 'number' && Date.now() > data.until) return
    event.ports[0]?.postMessage(true)
    const route = appPath(data.path)
    const now = here()
    // An unreadable notice says nothing about where to go: being in front is enough.
    if (route === '/' || route === now || staysOn(now?.split('?')[0] ?? '', data.stay)) return
    go(route)
  }
  navigator.serviceWorker.addEventListener('message', onMessage)
  return () => navigator.serviceWorker.removeEventListener('message', onMessage)
}

/** What was typed in a dialog or a form and is still on screen. */
const written = new Set<Element>()
let listening = false
const holds = (field: Element) =>
  field.isConnected &&
  (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
    ? field.value.trim() !== ''
    : (field.textContent ?? '').trim() !== '')

function onInput(event: Event) {
  const field = event.target
  if (!(field instanceof HTMLElement) || !field.closest('[role="dialog"], form')) return
  if (field.closest('[type="search"], [role="searchbox"], [role="combobox"], [role="search"]'))
    return
  if (field instanceof HTMLInputElement && /^(?:checkbox|radio|range|file)$/.test(field.type))
    return
  for (const old of written) if (!old.isConnected) written.delete(old)
  written.add(field)
}

/**
 * Whether leaving now would lose words nobody guards. In use, a dialog covers the links of its page,
 * so most have no guard of their own; a notice is the one way out that reaches behind them. A page
 * with a guard answers for itself: it is the one that stops an unload.
 */
export function somethingWritten(): boolean {
  const guarded = !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  return !guarded && [...written].some(holds)
}
