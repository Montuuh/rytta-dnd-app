import { useEffect } from 'react'

const STOP = 'data-mantine-stop-propagation'
/**
 * What closes on Escape by itself while it is open: a picker's field (Mantine's combobox target
 * handles the key) and anything inside a dropdown (a popover or menu closes from its dropdown).
 * A popover's or menu's own button does not: Escape there closes the overlay.
 */
const NESTED = [
  '[role="combobox"][aria-expanded="true"]',
  '[aria-haspopup="listbox"][aria-expanded="true"]',
  '.mantine-Popover-dropdown',
  '[role="menu"]',
].join(', ')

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
      // A list, menu or picker open inside the overlay closes first, by its own key handling.
      const from = event.target instanceof Element ? event.target : null
      if (from?.closest(NESTED)) return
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
