/**
 * The ref of a row fixed at the foot of a page. It keeps the row's height in `--foot-room`, for the
 * page's `scroll-padding-bottom`: what is being written stays above the row however tall it grows. With
 * `data-page-foot` on it the page takes that padding by itself (styles.css), on a phone over its bar.
 * A button that the row covers as it grows, such as the one just pressed, is brought back in sight;
 * one that was out of sight before is left there, with whoever scrolled away from it.
 */
export function footRoom(foot: HTMLElement | null) {
  if (!foot) return
  const root = document.documentElement
  let height = foot.offsetHeight
  const observer = new ResizeObserver(() => {
    // In a tab that is not the open one: whoever is seen keeps its own height there.
    if (!foot.offsetHeight) return
    const grown = foot.offsetHeight - height
    height += grown
    root.style.setProperty('--foot-room', `${height}px`)
    const pressed = document.activeElement
    if (!(pressed instanceof HTMLButtonElement) || foot.contains(pressed)) return
    const edge = foot.getBoundingClientRect().top
    const { top, bottom } = pressed.getBoundingClientRect()
    if (top >= 0 && top < edge + grown && bottom > edge)
      pressed.scrollIntoView({ block: 'nearest' })
  })
  observer.observe(foot)
  return () => {
    observer.disconnect()
    root.style.removeProperty('--foot-room')
  }
}
