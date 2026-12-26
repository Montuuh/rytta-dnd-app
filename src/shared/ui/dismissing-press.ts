const openTrigger = '[aria-haspopup="menu"][aria-expanded="true"]'
const controls = 'a, button, input, label, select, textarea, [role="button"], [role="switch"]'

/** Whether a press here would open a card or a row that opens as a whole. */
function opensWhole(target: Element) {
  const whole = target.closest<HTMLElement>('li, tr, .campaign-card')
  if (!whole || target.closest('nav')) return false
  const control = target.closest<HTMLElement>(controls)
  // The words and the picture of a card, or the link that stretches over it.
  if (!control || !whole.contains(control) || control.matches('.campaign-card a')) return true
  // What opens a row takes most of its width; the other controls of the row are small.
  return control.offsetWidth >= whole.offsetWidth / 2
}

/**
 * A press outside an open menu that lands on a card or a row only closes the menu: those open as a
 * whole, so the press meant to back out would leave the page. A control of its own (a filter, a
 * tab, a section of the navigation, another menu) still takes the press that closes the menu
 * (RYT-136). Mantine closes the menu as the press begins, so the click that follows is the one held
 * back. Listens for every menu at once; returns the way to stop.
 */
export function holdDismissingPresses(): () => void {
  let dismissing = false
  const onPress = ({ target }: Event) => {
    dismissing =
      document.querySelector(openTrigger) !== null &&
      target instanceof Element &&
      target.closest(`[role="menu"], ${openTrigger}`) === null &&
      opensWhole(target)
  }
  // A key, or a press that turned into a scroll: no click of that press will follow.
  const forget = () => {
    dismissing = false
  }
  const onClick = (event: Event) => {
    if (!dismissing) return
    dismissing = false
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  window.addEventListener('pointerdown', onPress, true)
  window.addEventListener('keydown', forget, true)
  window.addEventListener('pointercancel', forget, true)
  window.addEventListener('click', onClick, true)
  return () => {
    window.removeEventListener('pointerdown', onPress, true)
    window.removeEventListener('keydown', forget, true)
    window.removeEventListener('pointercancel', forget, true)
    window.removeEventListener('click', onClick, true)
  }
}
