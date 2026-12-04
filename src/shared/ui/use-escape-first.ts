import { useEffect } from 'react'

const STOP = 'data-mantine-stop-propagation'

/**
 * RYT-210: an overlay opened over another one closes alone on Escape. Mantine closes every open
 * overlay on a window keydown, but skips one whose key target carries `data-mantine-stop-propagation`
 * (the mark its own dropdowns use). While this overlay is open each element that takes focus
 * carries the mark, so the overlay under it stays; this overlay closes itself. The body carries it
 * too: a focused control that leaves the page (a restored row losing its button) drops the focus
 * there, and Mantine's window listener runs before this one.
 */
export function useEscapeFirst(opened: boolean, close: () => void) {
  useEffect(() => {
    if (!opened) return
    const marked = new Set<Element>()
    const mark = (node: EventTarget | null) => {
      if (!(node instanceof HTMLElement)) return
      if (node.hasAttribute(STOP)) return
      node.setAttribute(STOP, 'true')
      marked.add(node)
    }
    const onFocusIn = (event: FocusEvent) => mark(event.target)
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.stopPropagation()
      close()
    }
    mark(document.body)
    mark(document.activeElement)
    document.addEventListener('focusin', onFocusIn, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('focusin', onFocusIn, true)
      document.removeEventListener('keydown', onKey, true)
      marked.forEach((node) => node.removeAttribute(STOP))
    }
  }, [opened, close])
}
