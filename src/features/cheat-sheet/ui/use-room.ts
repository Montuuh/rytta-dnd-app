import { useSyncExternalStore } from 'react'
import { readWindow } from '@/shared/ui/use-page-at-least'
import { hasRoom } from '../domain/beside'

/** A field of the sheet that brings the keyboard up. */
const field = '.chs-content :is(textarea, input, [contenteditable="true"])'
/** The window grows back a moment after the field is left. */
const closing = 1000
let leftAt = -Infinity
let roomy = false

const writing = () => document.activeElement?.matches(field) || performance.now() - leftAt < closing

/**
 * Some browsers take the height of their keyboard from the window. Whoever writes on the sheet has
 * not lost its room for that: another frame would take the field from under their hands.
 */
function readRoom() {
  const size = readWindow()
  const lowOnly = !hasRoom(size) && hasRoom({ ...size, height: Infinity })
  roomy = lowOnly ? roomy && writing() : hasRoom(size)
  return roomy
}

const resized = (changed: () => void) => {
  let timer = 0
  const onLeave = ({ target }: FocusEvent) => {
    if (!(target instanceof Element && target.matches(field))) return
    leftAt = performance.now()
    window.clearTimeout(timer)
    timer = window.setTimeout(changed, closing + 50)
  }
  window.addEventListener('resize', changed)
  document.addEventListener('focusout', onLeave)
  // Larger letters move the page without another window.
  const observer = new ResizeObserver(changed)
  observer.observe(document.documentElement)
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('resize', changed)
    document.removeEventListener('focusout', onLeave)
    observer.disconnect()
  }
}

/** The window has room for more than the sheet over the page. */
export const useRoom = () => useSyncExternalStore(resized, readRoom, () => false)
