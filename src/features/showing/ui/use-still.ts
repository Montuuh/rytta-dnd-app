import { useCallback, useLayoutEffect, useRef } from 'react'

/** A press takes this long, at most, from being aimed to landing. */
const aimMs = 450

/** Whether `what` came to this place only a moment ago, from when it is first drawn. */
export function useStill(what: string) {
  const since = useRef(0)
  useLayoutEffect(() => {
    since.current = performance.now()
  }, [what])
  return useCallback(() => performance.now() - since.current < aimMs, [])
}
