import { slideOf } from './ledger-slide'

const openOne = '[aria-selected="true"], [aria-current]:not([aria-current="false"]), [data-active]'

/**
 * The ref of a row of tabs that slides when they do not fit (theme.ts gives it to every `Tabs.List`):
 * the open one is brought into sight, and `data-more` and `data-moved` say at which edge the row fades
 * (controls.css). The page never moves with it.
 */
export function tabRow(row: HTMLElement | null) {
  if (!row) return
  const edges = () => {
    const { slides, moved, more } = slideOf(row)
    row.toggleAttribute('data-slides', slides)
    row.toggleAttribute('data-moved', moved)
    row.toggleAttribute('data-more', more)
  }
  const settle = () => {
    const open = row.querySelector(openOne)
    if (open && slideOf(row).slides) {
      const [place, tab] = [row.getBoundingClientRect(), open.getBoundingClientRect()]
      // Whole and clear of both faded edges, it stays where the finger found it.
      if (tab.left < place.left + 40 || tab.right > place.right - 40)
        row.scrollLeft += tab.left + tab.width / 2 - (place.left + place.width / 2)
    }
    edges()
  }
  const size = new ResizeObserver(settle)
  const watch = () => {
    size.observe(row)
    for (const tab of row.children) size.observe(tab)
  }
  const chosen = new MutationObserver(() => {
    watch()
    settle()
  })
  chosen.observe(row, {
    subtree: true,
    childList: true,
    attributeFilter: ['aria-selected', 'aria-current', 'data-active'],
  })
  row.addEventListener('scroll', edges, { passive: true })
  watch()
  settle()
  return () => {
    size.disconnect()
    chosen.disconnect()
    row.removeEventListener('scroll', edges)
  }
}
