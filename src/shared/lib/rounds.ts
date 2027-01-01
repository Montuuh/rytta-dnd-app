/**
 * Answers many signals with few rounds: the first waits `gatherMs` for those that come with it, only one is on its
 * way, and the next leaves `gapMs` after it ends at the earliest. Signals that never stop cannot starve it: a
 * round is never cut for a newer one.
 */
export function rounds(
  run: () => Promise<unknown>,
  { gatherMs, gapMs }: { gatherMs: number; gapMs: number },
) {
  let waiting: ReturnType<typeof setTimeout> | undefined
  let running = false
  let again = false
  let stopped = false
  const start = () => {
    waiting = undefined
    running = true
    again = false
    void run()
      .catch(() => {})
      .finally(() => {
        running = false
        // Even with nothing to ask: what comes next keeps its distance.
        if (!stopped) waiting = setTimeout(() => (again ? start() : (waiting = undefined)), gapMs)
      })
  }
  return {
    ask() {
      if (stopped) return
      if (running || waiting) again = true
      if (!running) waiting ??= setTimeout(start, gatherMs)
    },
    stop() {
      stopped = true
      clearTimeout(waiting)
    },
  }
}
