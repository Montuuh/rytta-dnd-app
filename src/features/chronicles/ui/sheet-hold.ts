import { createContext, useCallback, useContext, useEffect, useState } from 'react'

/**
 * Mantine closes every open overlay on one Escape. A phone sheet that holds a card keeps itself
 * open while a dialog opened from that card is up (as layout.tsx does for its own dialogs): the
 * dialog holds the sheet while it is mounted.
 */
export const SheetHold = createContext<((held: boolean) => void) | null>(null)

/** The sheet's side: whether something holds it, and the value to provide. */
export function useSheetHolds() {
  const [holds, setHolds] = useState(0)
  const hold = useCallback((held: boolean) => setHolds((n) => Math.max(0, n + (held ? 1 : -1))), [])
  return { held: holds > 0, hold }
}

/** The dialog's side: holds the sheet around it while mounted. */
export function useHoldSheet() {
  const hold = useContext(SheetHold)
  useEffect(() => {
    if (!hold) return
    hold(true)
    return () => hold(false)
  }, [hold])
}
