/** Runs once the page has settled; Safari has no idle callback. Returns how to call it off. */
export function whenIdle(run: () => void) {
  if (typeof window.requestIdleCallback !== 'function') {
    const timer = window.setTimeout(run, 2000)
    return () => window.clearTimeout(timer)
  }
  const id = window.requestIdleCallback(run, { timeout: 5000 })
  return () => window.cancelIdleCallback(id)
}
