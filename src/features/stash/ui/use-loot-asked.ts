import { useEffect, useState, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { catalogueQuery } from '@/features/inventory'

const inSight = (element: HTMLElement | null) => {
  if (!element) return false
  const { top, bottom } = element.getBoundingClientRect()
  return bottom > 0 && top < window.innerHeight
}

/** After this long the DM is not waiting any more, and nothing opens by itself. */
const waitMs = 8_000

/**
 * The DM's "Dejar algo" needs the storeroom. While it is read the button that was pressed says so; it
 * opens only for a DM who is still there, never over something else. Without connection, after a
 * failure or a long wait that press is over: the button says it and opens with the next one.
 */
export function useLootAsked(campaignId: string, button: RefObject<HTMLButtonElement | null>) {
  const { state } = useAuth()
  const [pressed, setPressed] = useState<'waiting' | 'over' | null>(null)
  const [open, setOpen] = useState(false)
  const { data, isError, fetchStatus } = useQuery({
    ...catalogueQuery(state.user!.id, campaignId),
    enabled: pressed === 'waiting' || open,
  })
  const ready = data !== undefined
  if (
    pressed === 'waiting' &&
    !ready &&
    (fetchStatus === 'paused' || (isError && fetchStatus === 'idle'))
  )
    setPressed('over')
  useEffect(() => {
    if (pressed !== 'waiting' || ready) return
    const timer = window.setTimeout(() => setPressed('over'), waitMs)
    return () => window.clearTimeout(timer)
  }, [pressed, ready])
  useEffect(() => {
    if (!pressed) return
    if (ready && pressed === 'waiting') {
      const waits = inSight(button.current) && !document.querySelector('[role="dialog"]')
      const frame = requestAnimationFrame(() => {
        setPressed(null)
        if (waits) setOpen(true)
      })
      return () => cancelAnimationFrame(frame)
    }
    // Another press, or the keyboard on another control: the DM has gone on. Scrolling is not that.
    const elsewhere = ({ target }: Event) => {
      if (!(target instanceof Node && button.current?.contains(target))) setPressed(null)
    }
    window.addEventListener('click', elsewhere, true)
    window.addEventListener('focusin', elsewhere, true)
    return () => {
      window.removeEventListener('click', elsewhere, true)
      window.removeEventListener('focusin', elsewhere, true)
    }
  }, [pressed, button, ready])
  return {
    items: open ? data : undefined,
    failed: pressed === 'over',
    waiting: pressed === 'waiting' && !ready,
    ask: () => {
      if (ready) {
        setPressed(null)
        setOpen(true)
      } else setPressed('waiting')
    },
    close: () => setOpen(false),
  }
}
