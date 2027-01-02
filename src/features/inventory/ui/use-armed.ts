import { useEffect, useState, type KeyboardEvent } from 'react'
import { useHoldSecondTap } from '@/shared/ui/use-second-tap'

/**
 * RYT-293: what asks for a second press because it cannot be undone. Escape, Tab or a press anywhere else lets it go.
 * Only once that press is over: letting go takes the warning away and moves what is under it, and the press would land
 * on something that nobody chose. `props` go on the button.
 */
export function useArmed<T extends string>() {
  const [armed, setArmed] = useState<T | null>(null)
  // The second tap of a double tap never takes for read what has just been said.
  useHoldSecondTap(armed ?? '')
  useEffect(() => {
    if (armed === null) return
    const timers = new Set<number>()
    // What that press armed in its place stays.
    const letGo = (after: number) => (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[data-armed]')) return
      timers.add(window.setTimeout(() => setArmed((now) => (now === armed ? null : now)), after))
    }
    // A tap on nothing gives no click on some phones; its own click comes soon after it.
    const up = letGo(400)
    const click = letGo(0)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('click', click, true)
    return () => {
      for (const timer of timers) window.clearTimeout(timer)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('click', click, true)
    }
  }, [armed])
  const props = (key: T) => ({
    'data-armed': armed === key || undefined,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Tab') setArmed(null)
    },
    // That Escape is not for what is open around it.
    'data-mantine-stop-propagation': armed === key ? 'true' : undefined,
  })
  return { armed, setArmed, props }
}
