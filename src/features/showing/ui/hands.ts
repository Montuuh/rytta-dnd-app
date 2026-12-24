/**
 * RYT-266: what a person's hands are doing now, for whatever would open over them. Read from the DOM and
 * from the window's own events, so it holds for every screen without each one having to say it.
 */

// The browser takes a finger that scrolls away from the page (`pointercancel`), so touches are counted
// apart; the end of a drag whose element is gone is never told, and the next press clears it.
const pointers = new Set<number>()
let touches = 0
let dragging = false
let released = Number.NEGATIVE_INFINITY

if (typeof window !== 'undefined') {
  const passive = { capture: true, passive: true } as const
  const freed = () => {
    released = performance.now()
  }
  window.addEventListener(
    'pointerdown',
    ({ pointerId, isPrimary }) => {
      if (isPrimary) {
        pointers.clear()
        dragging = false
      }
      pointers.add(pointerId)
    },
    passive,
  )
  for (const kind of ['pointerup', 'pointercancel'] as const)
    window.addEventListener(
      kind,
      ({ pointerId }) => {
        pointers.delete(pointerId)
        freed()
      },
      passive,
    )
  for (const kind of ['touchstart', 'touchend', 'touchcancel'] as const)
    window.addEventListener(
      kind,
      (event) => {
        touches = event.touches.length
        freed()
      },
      passive,
    )
  window.addEventListener('dragstart', () => (dragging = true), passive)
  for (const kind of ['dragend', 'drop'] as const)
    window.addEventListener(
      kind,
      () => {
        dragging = false
        freed()
      },
      passive,
    )
}

/** What a press opens is on screen this long after it: until then nobody knows whether it is busy. */
const afterRelease = 350

/** A finger on the screen, a button held, something being dragged, or a press that has just ended. */
export const handsOn = () =>
  pointers.size > 0 || touches > 0 || dragging || performance.now() - released < afterRelease

export const diceRolling = () => document.querySelector('.dice-stage.is-rolling') !== null

/** In a fight: on its own screen and on the map of a phone. */
export const ownTurn = () =>
  document.documentElement.hasAttribute('data-own-turn') ||
  document.querySelector('.tt-pm-strip.is-yours') !== null

/*
 * Layers without a dialog role that hold something half done or that runs out: the bar of a sheet being
 * edited, the keys and the list of the chronicle's editor, and a notice whose button is there for
 * seconds. The notice of the news is left out: what it leads to stays in its tray.
 */
const halfDone = [
  '.edit-line',
  '.chr-book-kb',
  '.chr-book-menu',
  '.stash-notice .stash-notice-back',
  '.mantine-Notification-root:not(.nw-notice) button:not(.mantine-Notification-closeButton)',
].join(', ')
export const somethingHalfDone = () =>
  [...document.querySelectorAll(halfDone)].some((layer) => layer.getClientRects().length > 0)

/**
 * For a moment no press does anything: what is under the finger has just changed by itself, and the
 * press was meant for what was there.
 */
export function ignorePresses(moment = 400) {
  const kinds = ['pointerdown', 'mousedown', 'click'] as const
  const hold = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  for (const kind of kinds) window.addEventListener(kind, hold, true)
  window.setTimeout(() => {
    for (const kind of kinds) window.removeEventListener(kind, hold, true)
  }, moment)
}
