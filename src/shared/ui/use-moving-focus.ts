import { useCallback, useRef } from 'react'

/** Where the caret was in a field; null in any other control. */
const caretOf = (node: HTMLElement) =>
  node instanceof HTMLInputElement ? node.selectionStart : null

/**
 * RYT-269: for a control that is drawn in one place or in another, as the button of an empty page
 * that goes to the head once there is something. Whoever had the keyboard on it keeps it, in a field
 * from the same letter. The first of the pair is the ref for it in every place; the second holds
 * where it stands.
 */
export function useMovingFocus<T extends HTMLElement>() {
  const now = useRef<T | null>(null)
  const held = useRef<{ caret: number | null } | null>(null)
  const ref = useCallback((node: T | null) => {
    if (!node) return
    now.current = node
    const { activeElement } = document
    if (held.current && (!activeElement || activeElement === document.body)) {
      node.focus({ preventScroll: true })
      const { caret } = held.current
      if (caret !== null && node instanceof HTMLInputElement) node.setSelectionRange(caret, caret)
    }
    held.current = null
    return () => {
      held.current = document.activeElement === node ? { caret: caretOf(node) } : null
      if (now.current === node) now.current = null
    }
  }, [])
  return [ref, now] as const
}
