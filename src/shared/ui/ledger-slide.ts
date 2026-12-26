/** Whether a table is wider than its place, whether it was slid, and whether more waits at the end. */
export function slideOf(box: { scrollLeft: number; scrollWidth: number; clientWidth: number }) {
  const room = box.scrollWidth - box.clientWidth
  // Fractions of a pixel are not something to slide to.
  const slides = room > 1
  return { slides, moved: slides && box.scrollLeft > 1, more: slides && box.scrollLeft < room - 1 }
}
