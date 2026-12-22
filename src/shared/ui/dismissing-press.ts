/**
 * A press outside an open menu that lands on a card or a row only closes the menu: those open as a
 * whole, so the press meant to back out would leave the page. A control of its own (a filter, a
 * tab) still takes the press that closes the menu (RYT-136). Mantine closes the menu as the press
 * begins, so the click that follows is the one held back. Listens for every menu at once; returns
 * the way to stop.
 */
export function holdDismissingPresses(): () => void {
  let dismissing = false
  const openTrigger = '[aria-haspopup="menu"][aria-expanded="true"]'
  const opensWhole = 'li, tr, .campaign-card'
  const onPress = ({ target }: Event) => {
    dismissing =
      document.querySelector(openTrigger) !== null &&
      target instanceof Element &&
      target.closest(`[role="menu"], ${openTrigger}`) === null &&
      target.closest(opensWhole) !== null
  }
  const onKey = () => {
    dismissing = false
  }
  const onClick = (event: Event) => {
    if (!dismissing) return
    dismissing = false
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  window.addEventListener('pointerdown', onPress, true)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('click', onClick, true)
  return () => {
    window.removeEventListener('pointerdown', onPress, true)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('click', onClick, true)
  }
}
