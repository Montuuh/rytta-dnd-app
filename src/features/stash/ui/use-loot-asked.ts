import { useEffect, useState, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { catalogueQuery } from '@/features/inventory'

const inSight = (element: HTMLElement | null) => {
  if (!element) return false
  const { top, bottom } = element.getBoundingClientRect()
  return bottom > 0 && top < window.innerHeight
}

/**
 * The DM's "Dejar algo" needs the storeroom. While it is read, or could not be, the button that was
 * pressed says so; it opens only for a DM who is still there, never over something else.
 */
export function useLootAsked(campaignId: string, button: RefObject<HTMLButtonElement | null>) {
  const { state } = useAuth()
  const [asked, setAsked] = useState(false)
  const [open, setOpen] = useState(false)
  const { data, isError, fetchStatus, refetch } = useQuery({
    ...catalogueQuery(state.user!.id, campaignId),
    enabled: asked || open,
  })
  const ready = data !== undefined
  useEffect(() => {
    if (!asked) return
    if (ready) {
      const waits = inSight(button.current) && !document.querySelector('[role="dialog"]')
      const frame = requestAnimationFrame(() => {
        setAsked(false)
        if (waits) setOpen(true)
      })
      return () => cancelAnimationFrame(frame)
    }
    // Another press, or the keyboard on another control: the DM has gone on. Scrolling is not that.
    const elsewhere = ({ target }: Event) => {
      if (!(target instanceof Node && button.current?.contains(target))) setAsked(false)
    }
    window.addEventListener('click', elsewhere, true)
    window.addEventListener('focusin', elsewhere, true)
    return () => {
      window.removeEventListener('click', elsewhere, true)
      window.removeEventListener('focusin', elsewhere, true)
    }
  }, [asked, button, ready])
  const failed =
    asked && !ready && (fetchStatus === 'paused' || (isError && fetchStatus === 'idle'))
  return {
    items: open ? data : undefined,
    failed,
    waiting: asked && !ready && !failed,
    ask: () => {
      if (ready) setOpen(true)
      else {
        setAsked(true)
        if (failed) void refetch()
      }
    },
    close: () => setOpen(false),
  }
}
