import { useEffect, useState } from 'react'
import { inUse } from '@/shared/ui/in-use'

/** After something was in use, whoever closed it may be about to begin the next thing. */
const settleMs = 1500

/** Nothing being written, no dialog, sheet or menu open, and somebody to see it. */
export const screenIsQuiet = () => document.visibilityState === 'visible' && !inUse()

/** The control that has focus; the page itself is not one to go back to. */
const focused = () => {
  const active = document.activeElement
  return active instanceof HTMLElement && active !== document.body && active.tabIndex >= 0
    ? active
    : null
}

const idle = { now: false, opener: null }

/**
 * Whether what waits may open over the screen: at once when nothing is in use, otherwise a moment
 * after. It holds from then on, since what opened is itself a dialog. `opener` is what had focus.
 */
export function useQuietScreen(waiting: boolean) {
  const [state, setState] = useState<{ now: boolean; opener: HTMLElement | null }>(idle)
  if (!waiting && state.now) setState(idle)
  useEffect(() => {
    if (!waiting) return
    let used = Number.NEGATIVE_INFINITY
    const look = () => {
      const now = performance.now()
      if (!screenIsQuiet()) used = now
      else if (now - used >= settleMs) {
        window.clearInterval(timer)
        setState({ now: true, opener: focused() })
      }
    }
    const timer = window.setInterval(look, 250)
    look()
    return () => window.clearInterval(timer)
  }, [waiting])
  return state
}
