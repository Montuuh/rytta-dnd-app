/**
 * Whether the keyboard has fallen out of the page's controls: to the body, to an element that left
 * the page or was turned off, or into `leaving` (something about to close, such as a notice).
 */
export function focusLost(leaving?: string) {
  const now = document.activeElement
  return (
    !now ||
    now === document.body ||
    !now.isConnected ||
    now.matches(':disabled') ||
    (leaving !== undefined && now.closest(leaving) !== null)
  )
}
