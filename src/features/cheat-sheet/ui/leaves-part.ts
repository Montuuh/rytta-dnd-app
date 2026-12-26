import { useEffect, useState, useSyncExternalStore, type ComponentType } from 'react'
import { loadPart } from '@/shared/lib/failed-parts'
import { loadWholeRules } from '../content/whole'

/**
 * The leaves are a part of their own, kept here once loaded: `React.lazy` would show the blank
 * lines for a moment at every opening, also with the part at hand.
 */
let leaves: ComponentType | null = null
let asking: Promise<void> | null = null
const listeners = new Set<() => void>()

export function loadLeaves(): Promise<void> {
  if (leaves) return Promise.resolve()
  asking ??= loadPart(() => import('./leaves'))
    .then((module) => {
      leaves = module.Leaves
      for (const listener of listeners) listener()
    })
    .finally(() => {
      asking = null
    })
  return asking
}
/** As a hand reaches the button. */
export const wantLeaves = () => void loadLeaves().catch(() => undefined)

/** Everything the sheet needs without connection: asking for it leaves it with the offline shell. */
export const keepSheet = () =>
  void loadLeaves()
    .then(loadWholeRules)
    .catch(() => undefined)

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function useLeaves() {
  const Leaves = useSyncExternalStore(
    subscribe,
    () => leaves,
    () => leaves,
  )
  const [failures, setFailures] = useState(0)
  const [trying, setTrying] = useState(true)
  useEffect(() => {
    if (Leaves || !trying) return
    let here = true
    loadLeaves()
      .catch(() => here && setFailures((count) => count + 1))
      .finally(() => here && setTrying(false))
    return () => {
      here = false
    }
  }, [Leaves, trying])
  return {
    Leaves,
    failed: failures > 0 && !trying,
    // After an update the old part is gone for good: only the page brings the new one.
    reloads: failures > 1,
    retry: () => setTrying(true),
  }
}
