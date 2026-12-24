import { useCallback } from 'react'

/**
 * The height of the notices that stay at the top of every page (no connection, the Player view, a rest,
 * what the DM is showing), as `--notices-h` on the root: 0 without any. This is its only owner.
 */
export function useNoticesHeight() {
  return useCallback((node: HTMLElement | null) => {
    if (!node) return
    const root = document.documentElement
    const measure = () => root.style.setProperty('--notices-h', `${node.offsetHeight}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--notices-h')
    }
  }, [])
}
