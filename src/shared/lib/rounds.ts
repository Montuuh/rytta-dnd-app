/**
 * Answers many signals with few rounds: the first waits `gatherMs` for those that come with it, only one is on its
 * way, and the next leaves `gapMs` after it ends at the earliest. Signals that never stop cannot starve it: a
 * round is never cut for a newer one. One that does not end in `limitMs` is left behind.
 */
export function rounds(
  run: () => Promise<unknown>,
  { gatherMs, gapMs, limitMs }: { gatherMs: number; gapMs: number; limitMs: number },
) {
  let waiting: ReturnType<typeof setTimeout> | undefined
  let running = false
  let again = false
  let stopped = false
  const start = () => {
    waiting = undefined
    running = true
    again = false
    let limit: ReturnType<typeof setTimeout> | undefined
    const tooLong = new Promise<void>((resolve) => (limit = setTimeout(resolve, limitMs)))
    void Promise.race([run(), tooLong])
      .catch(() => {})
      .finally(() => {
        clearTimeout(limit)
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
