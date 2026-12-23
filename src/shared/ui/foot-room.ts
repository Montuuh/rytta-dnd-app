/**
 * The ref of a row fixed at the foot of a page. It keeps the row's height in `--foot-room`, for the
 * page's `scroll-padding-bottom`: what is being written stays above the row however tall it grows.
 * A button that the row covers as it grows, such as the one just pressed, is brought back in sight.
 */
export function footRoom(foot: HTMLElement | null) {
  if (!foot) return
  const root = document.documentElement
  const observer = new ResizeObserver(() => {
    root.style.setProperty('--foot-room', `${foot.offsetHeight}px`)
    const pressed = document.activeElement
    if (pressed instanceof HTMLButtonElement && !foot.contains(pressed))
      pressed.scrollIntoView({ block: 'nearest' })
  })
  observer.observe(foot)
  return () => {
    observer.disconnect()
    root.style.removeProperty('--foot-room')
  }
}
