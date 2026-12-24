/**
 * RYT-266: while a map is open, the notices at the top of the page (what the DM is showing, a rest, no
 * connection) lie over the top of its board instead of pushing it: it never moves under a finger when
 * one comes or goes. The board can be moved from under them. For the `ref` of the board's frame; the map
 * of a phone, which has no page around it, places them by itself.
 */
export function noticesOverBoard(frame: HTMLElement | null) {
  const notices = document.querySelector<HTMLElement>('.top-notices')
  if (!frame || !notices) return
  const root = document.documentElement
  root.classList.add('tt-over-board')
  const place = () => {
    const board = frame.getBoundingClientRect()
    const from = (notices.offsetParent ?? document.body).getBoundingClientRect()
    notices.style.setProperty('--tt-over-top', `${board.top - from.top}px`)
    notices.style.setProperty('--tt-over-left', `${board.left - from.left}px`)
    notices.style.setProperty('--tt-over-width', `${board.width}px`)
  }
  place()
  const observer = new ResizeObserver(place)
  observer.observe(frame)
  // What is above it may grow without changing its size.
  observer.observe(document.body)
  window.addEventListener('resize', place)
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', place)
    root.classList.remove('tt-over-board')
    for (const side of ['top', 'left', 'width']) notices.style.removeProperty(`--tt-over-${side}`)
  }
}
