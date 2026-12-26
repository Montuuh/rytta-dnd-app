/**
 * RYT-262: a number field that refuses what was typed says why once it is left. The press that left
 * it may be the one that goes on (Siguiente, Forjar objeto): that button asks `refusalJustSaid` first
 * and stays, so the reason is read where it was said. The next press goes on.
 */
let said: (() => HTMLElement | null) | null = null

const show = (reason: () => HTMLElement | null) =>
  requestAnimationFrame(() => reason()?.scrollIntoView({ block: 'nearest' }))

/** While a button is held nothing moves under it: the press would be lost. */
function showOnceReleased(reason: () => HTMLElement | null) {
  if (document.querySelector('body :active'))
    window.addEventListener('mouseup', () => show(reason), { capture: true, once: true })
  else show(reason)
}

export function sayRefusal(reason: () => HTMLElement | null) {
  said = reason
  const over = () => {
    window.removeEventListener('pointerdown', over, true)
    window.removeEventListener('keydown', over, true)
    if (said === reason) said = null
  }
  window.addEventListener('pointerdown', over, true)
  window.addEventListener('keydown', over, true)
  showOnceReleased(reason)
}

/** Whether this same press made a field say its refusal. Asking uses it up. */
export function refusalJustSaid() {
  const reason = said
  said = null
  // A field that left the page meanwhile has nothing to read.
  if (!reason?.()) return false
  show(reason)
  return true
}
