import { useId, useLayoutEffect, useSyncExternalStore } from 'react'

/** The overlays that are open, the last one over the others; and the one that answers Escape. */
let open: readonly string[] = []
let top: string | null = null
const readers = new Set<() => void>()
const settle = () => {
  top = open.at(-1) ?? null
  for (const read of readers) read()
}
const subscribe = (read: () => void) => {
  readers.add(read)
  return () => void readers.delete(read)
}

/**
 * RYT-291: whether an overlay is the one over all the others. Escape undoes one step: each of several open
 * overlays hears it, and only the last one answers. As it closes, the one under it takes its place once that key
 * has been heard by all: React has already drawn the change before the next of them hears the same key.
 */
export function useTopmost(opened: boolean) {
  const id = useId()
  useLayoutEffect(() => {
    if (!opened) return
    open = [...open, id]
    settle()
    return () => {
      open = open.filter((one) => one !== id)
      window.setTimeout(settle, 0)
    }
  }, [opened, id])
  const over = useSyncExternalStore(subscribe, () => top)
  return over === null || over === id
}
