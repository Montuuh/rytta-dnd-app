const near = 32
/** Where the last press was, if a press was the last thing done: a key has no second tap. */
let last: { x: number; y: number } | null = null
if (typeof window !== 'undefined') {
  const listen = { capture: true, passive: true }
  window.addEventListener('pointerdown', ({ clientX: x, clientY: y }) => (last = { x, y }), listen)
  window.addEventListener('keydown', () => (last = null), listen)
}

/** Whether a press is the second tap of the one that changed the screen. The keyboard has none. */
export const isSecondTap = (
  first: { x: number; y: number },
  press: { x: number; y: number; byHand: boolean },
) => press.byHand && Math.hypot(press.x - first.x, press.y - first.y) < near

/**
 * Call it as what is under the finger changes: a sheet that closes, a step that takes the place of
 * another. The second tap of a double tap would press what is there now. For a moment a press on
 * that same spot does nothing; anywhere else it counts.
 */
export function ignoreSecondTap(moment = 400) {
  const first = last
  if (!first) return
  const kinds = ['pointerdown', 'mousedown', 'click'] as const
  const hold = (event: MouseEvent) => {
    const { clientX: x, clientY: y } = event
    // A click made with the keyboard counts no taps.
    if (!isSecondTap(first, { x, y, byHand: event.type !== 'click' || event.detail > 0 })) {
      // A press elsewhere came next: there is no second tap any more.
      if (event.type === 'pointerdown') release()
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const release = () => {
    window.clearTimeout(timer)
    window.removeEventListener('keydown', release, true)
    for (const kind of kinds) window.removeEventListener(kind, hold, true)
  }
  const timer = window.setTimeout(release, moment)
  for (const kind of kinds) window.addEventListener(kind, hold, true)
  // The keyboard was used since: the hand is elsewhere.
  window.addEventListener('keydown', release, true)
}
