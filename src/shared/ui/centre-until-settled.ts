/**
 * Scrolls an element reached by a link or a jump into place and keeps it there while the sections
 * around it replace their estimated spacers with real rows, until the user takes over the scroll (or
 * ~650 ms pass). A number holds the element's top that many pixels below the top of the window
 * instead. Inside `within`, a list that scrolls on its own, that list moves, and the page only as
 * much as the end of the list needs.
 */
export function centreUntilSettled(
  row: HTMLElement,
  block: ScrollLogicalPosition | number = 'center',
  within: HTMLElement | null = null,
) {
  let frame = 0
  let frames = 0
  const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
  const stop = () => {
    cancelAnimationFrame(frame)
    for (const name of events) window.removeEventListener(name, stop)
  }
  const step = () => {
    if (!row.isConnected) return stop()
    if (within) {
      const [own, list] = [row.getBoundingClientRect(), within.getBoundingClientRect()]
      within.scrollTop +=
        block === 'start'
          ? own.top - list.top - parseFloat(getComputedStyle(row).scrollMarginTop)
          : own.top + own.height / 2 - (list.top + list.height / 2)
      row.scrollIntoView({ block: 'nearest' })
    } else if (typeof block === 'number')
      window.scrollBy(0, row.getBoundingClientRect().top - block)
    else row.scrollIntoView({ block })
    if (++frames < 40) frame = requestAnimationFrame(step)
    else stop()
  }
  for (const name of events) window.addEventListener(name, stop, { passive: true })
  step()
}
