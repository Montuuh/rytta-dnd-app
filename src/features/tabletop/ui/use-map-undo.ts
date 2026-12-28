import { useCallback, useRef, useState } from 'react'

/** How many steps the DM can go back in one visit to a map. */
const depth = 40

export interface UndoStep {
  /** What was done, in words: the key says what it takes back. */
  label: string
  /**
   * Sends the writes that take it back. `failed` keeps the step for another try; `gone` drops it, because
   * something else has changed it since.
   */
  back: () => Promise<'done' | 'failed' | 'gone'>
}

/**
 * RYT-281: the DM's undo on a map, one step for each thing done on it (a move, a door with its rooms, a
 * side placed, a hit, a turn). It lives as long as the map is open; nothing of it is stored.
 */
export function useMapUndo() {
  const steps = useRef<UndoStep[]>([])
  const [last, setLast] = useState<string | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const push = useCallback((step: UndoStep) => {
    steps.current = [...steps.current, step].slice(-depth)
    setLast(step.label)
  }, [])
  /** Takes the last step back and says how it went. Asked twice in a row, the second waits its turn. */
  const undo = useCallback(() => {
    const next = queue.current.then(async () => {
      const step = steps.current.at(-1)
      if (!step) return null
      const outcome = await step.back()
      if (outcome !== 'failed') steps.current = steps.current.filter((s) => s !== step)
      setLast(steps.current.at(-1)?.label ?? null)
      return { label: step.label, outcome }
    })
    queue.current = next.catch(() => {})
    return next
  }, [])
  return { push, undo, last }
}
