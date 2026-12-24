/**
 * RYT-128: registers the offline shell worker (`sw.js`, written by the build) for production
 * builds only. Development servers never register it, and a page opened with `?no-sw` unregisters
 * it (see docs/offline-shell.md).
 */
export function registerOfflineShell(base: string, production: boolean) {
  if (!production || !('serviceWorker' in navigator)) return
  const container = navigator.serviceWorker
  if (new URLSearchParams(window.location.search).has('no-sw')) {
    void container.getRegistrations().then((all) => all.forEach((one) => void one.unregister()))
    return
  }
  const start = () =>
    void container
      .register(`${base}sw.js`, { scope: base })
      .then(() => container.ready)
      .then(async (registration) => {
        // The first visit loaded files before the worker controlled the page, and requests already
        // in flight when it took over still bypass it. Hand those over: what is loaded now, then
        // whatever finishes during the next minute (the worker skips what it already holds).
        if (!container.controller)
          await new Promise((resolve) =>
            container.addEventListener('controllerchange', resolve, { once: true }),
          )
        const own = (url: string) => url.startsWith(`${location.origin}${base}`)
        const loaded = new Set<string>()
        const tell = (worker: ServiceWorker | null, urls: string[]) => {
          if (urls.length) worker?.postMessage({ type: 'rytta-loaded', urls })
        }
        // RYT-268: after a release this page is already of the new build, but the worker that serves
        // it is still the former one, whose cache goes with it. The next one, which waits for every
        // tab to close, is told as well: otherwise the app would not open without signal until it had
        // been opened once more with it. Found within the first minute it is of this page's build, and
        // it is told for as long as the page is open: a part may be opened for the first time an hour
        // later. One found after that is of a build this page is not of.
        let next: ServiceWorker | null = null
        let first = true
        const look = () => {
          if (first) next = registration.installing ?? registration.waiting
        }
        const report = (urls: string[]) => {
          look()
          const mine = urls.filter(own)
          mine.forEach((url) => loaded.add(url))
          if (first) tell(registration.active, mine)
          tell(next, mine)
        }
        report(performance.getEntriesByType('resource').map((entry) => entry.name))
        if (typeof PerformanceObserver !== 'function') return
        const observer = new PerformanceObserver((list) =>
          report(list.getEntries().map((entry) => entry.name)),
        )
        observer.observe({ type: 'resource' })
        const found = () => {
          look()
          tell(next, [...loaded])
        }
        registration.addEventListener('updatefound', found)
        window.setTimeout(() => {
          look()
          first = false
          registration.removeEventListener('updatefound', found)
          if (!next) observer.disconnect()
        }, 60_000)
      })
      .catch(() => {})
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
}

/**
 * RYT-264: asks the worker that runs a question through a port. False when there is none, or it is
 * of a build that does not know the question and says nothing.
 */
export async function askShell(question: string, timeoutMs = 1000): Promise<boolean> {
  if (!('serviceWorker' in navigator)) return false
  const { port1, port2 } = new MessageChannel()
  let timer: number | undefined
  const silence = new Promise<boolean>((resolve) => {
    timer = window.setTimeout(() => resolve(false), timeoutMs)
  })
  const answer = navigator.serviceWorker.ready.then(
    (registration) =>
      new Promise<boolean>((resolve) => {
        port1.onmessage = (event) => resolve(event.data === true)
        registration.active?.postMessage(question, [port2])
      }),
  )
  try {
    return await Promise.race([answer, silence])
  } finally {
    window.clearTimeout(timer)
    port1.close()
  }
}

/**
 * Before the version notice reloads: let the newer worker take over so the next load drops the
 * old build's cache. Bounded, so Reload never hangs; navigations go to the network first anyway.
 */
export async function activateNewerShell(timeoutMs = 3000) {
  if (!('serviceWorker' in navigator)) return
  const container = navigator.serviceWorker
  const settled = new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs))
  const takeOver = (async () => {
    const registration = await container.getRegistration()
    if (!registration || !container.controller) return
    await registration.update().catch(() => {})
    const worker = registration.waiting ?? registration.installing
    if (!worker) return
    const changed = new Promise<void>((resolve) =>
      container.addEventListener('controllerchange', () => resolve(), { once: true }),
    )
    if (worker.state === 'installing')
      await new Promise<void>((resolve) =>
        worker.addEventListener('statechange', () => {
          if (worker.state !== 'installing') resolve()
        }),
      )
    worker.postMessage('rytta-activate')
    await changed
  })()
  await Promise.race([takeOver, settled])
}
