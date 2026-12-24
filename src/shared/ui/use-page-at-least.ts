import { useCallback, useSyncExternalStore } from 'react'

/**
 * RYT-268: something may stand at the right of the page and leave it narrower than the window, so
 * what the page draws there cannot ask for the width of the window alone. Only the fight and the map
 * are ever beside it. The column is `--aside-w` wide (styles.css); in letters, because it grows with
 * the reader's text.
 */
export const asideLetters = 21.5
/** With less than this left, the page beside it is as narrow as a phone's. */
const narrowLetters = 40

export type WindowSize = { width: number; height: number; letter: number }
export const readWindow = (): WindowSize => ({
  width: window.innerWidth,
  height: window.innerHeight,
  letter: Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
})
export const leftBeside = ({ width, letter }: WindowSize) => width / letter - asideLetters

const listeners = new Set<() => void>()
let held = 0

/** `html[data-aside]`, or `html[data-aside='narrow']`: the styles of what stands beside it. */
function mark() {
  const root = document.documentElement
  if (held === 0) root.removeAttribute('data-aside')
  else root.setAttribute('data-aside', leftBeside(readWindow()) < narrowLetters ? 'narrow' : '')
  for (const listener of listeners) listener()
}

/** The column takes its place, for as long as it stands; call `measure` when its own width changes. */
export function holdAside() {
  held += 1
  mark()
  window.addEventListener('resize', mark)
  return {
    measure: mark,
    release() {
      held -= 1
      window.removeEventListener('resize', mark)
      mark()
    },
  }
}

export function pageAtLeast(em: number) {
  // Alone on the window the page keeps the very query its styles use.
  if (held === 0) return window.matchMedia(`(min-width: ${em}em)`).matches
  return leftBeside(readWindow()) >= em
}

/** Whether the page has `em` of width, once what stands beside it has taken its own. */
export function usePageAtLeast(em: number) {
  const subscribe = useCallback(
    (changed: () => void) => {
      const media = window.matchMedia(`(min-width: ${em}em)`)
      media.addEventListener('change', changed)
      listeners.add(changed)
      return () => {
        media.removeEventListener('change', changed)
        listeners.delete(changed)
      }
    },
    [em],
  )
  return useSyncExternalStore(
    subscribe,
    () => pageAtLeast(em),
    () => false,
  )
}

const noted = (changed: () => void) => {
  listeners.add(changed)
  return () => void listeners.delete(changed)
}
/** Something stands beside the page. */
export const useAside = () =>
  useSyncExternalStore(
    noted,
    () => held > 0,
    () => false,
  )
