import { useLayoutEffect, useSyncExternalStore } from 'react'

let claims = 0
const listeners = new Set<() => void>()
const change = (by: 1 | -1) => {
  claims += by
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * One filled action per view (RYT-263). A card that waits for an answer claims it while it waits; the
 * button of whatever else is on the page asks `useMainActionClaimed` and is drawn outlined meanwhile.
 */
export function useClaimMainAction(waiting: boolean) {
  useLayoutEffect(() => {
    if (!waiting) return
    change(1)
    return () => change(-1)
  }, [waiting])
}

export const useMainActionClaimed = () =>
  useSyncExternalStore(
    subscribe,
    () => claims > 0,
    () => false,
  )
