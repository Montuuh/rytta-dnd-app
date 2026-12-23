import { flushSync } from 'react-dom'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'

/**
 * RYT-264: Ajustes lies over the page and belongs to the frame. A touched notice moves the page from
 * outside the frame, so it closes the drawer here first; its history entry goes back before the move.
 */
let closeOpen: (() => void) | null = null

/** Called by the frame while the drawer is open; answers how to let go. */
export function settingsAreOpen(close: () => void) {
  closeOpen = close
  return () => {
    if (closeOpen === close) closeOpen = null
  }
}

export function leaveSettings() {
  const close = closeOpen
  if (!close) return Promise.resolve()
  // Closed for real before waiting: left to React's own time, the entry could go back after the
  // move and undo it.
  flushSync(close)
  return afterOverlayEntriesSettle()
}
