import { useCallback, useRef } from 'react'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'

/** For a dialog that leaves the page as it closes: the keyboard goes back to what opened it. */
export function useFocusBack() {
  const from = useRef<Element | null>(null)
  const keep = useCallback(() => {
    from.current = document.activeElement
  }, [])
  const giveBack = useCallback(
    () =>
      focusWhenReady(() =>
        from.current instanceof HTMLElement && from.current.isConnected ? from.current : null,
      ),
    [],
  )
  return { keep, giveBack }
}
