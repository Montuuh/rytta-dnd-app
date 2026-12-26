import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  createHeldCommits,
  type HeldDecision,
  type HeldFailure,
  type HeldState,
} from '../../domain/dm-home'

type Driver = ReturnType<typeof createHeldCommits>

/**
 * RYT-255 (R2): the landing's held decisions. Leaving the page (unmount, `pagehide`) sends what
 * is still held; a tab closed before that leaves the request pending, never lost.
 */
export function useHeldCommits(options: {
  send: (key: string, decision: HeldDecision) => Promise<void>
  reason: (error: unknown) => HeldFailure
}) {
  const [state, setState] = useState<HeldState>({})
  const send = useEffectEvent(options.send)
  const reason = useEffectEvent(options.reason)
  const driver = useRef<Driver | null>(null)
  useEffect(() => {
    const held = createHeldCommits({
      send: (key, decision) => send(key, decision),
      reason: (error) => reason(error),
      onChange: setState,
    })
    driver.current = held
    const leave = () => held.flush()
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      held.flush()
      held.dispose()
      if (driver.current === held) driver.current = null
    }
  }, [])
  return {
    state,
    settle: useCallback((key: string, decision: HeldDecision) => {
      driver.current?.settle(key, decision)
    }, []),
    undo: useCallback((key: string) => driver.current?.undo(key), []),
    retry: useCallback((key: string) => driver.current?.retry(key), []),
    prune: useCallback((present: readonly string[]) => driver.current?.prune(present), []),
  }
}
