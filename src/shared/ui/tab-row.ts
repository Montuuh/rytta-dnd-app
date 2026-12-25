import { slideOf } from './ledger-slide'

/** Every way of saying "this one" in a row of tabs or in a strip of keys. */
const states = [
  'aria-selected',
  'aria-current',
  'aria-pressed',
  'aria-checked',
  'aria-expanded',
  'data-active',
  'data-checked',
]
const chosenOne = states.map((state) => `[${state}]:not([${state}='false'])`).join(', ')

/**
 * The ref of a row of tabs, or of a strip of keys, that slides when it does not fit (theme.ts gives it
 * to every `Tabs.List`): the one that is chosen is brought into sight, and `data-more` and `data-moved`
 * say at which edge the row fades (controls.css). The page never moves with it.
 */
export function tabRow(row: HTMLElement | null) {
  if (!row) return
  let chosen = row.querySelector(chosenOne)
  const edges = () => {
    const { slides, moved, more } = slideOf(row)
    row.toggleAttribute('data-slides', slides)
    row.toggleAttribute('data-moved', moved)
    row.toggleAttribute('data-more', more)
  }
  const settle = () => {
    if (chosen?.isConnected && slideOf(row).slides) {
      const [place, key] = [row.getBoundingClientRect(), chosen.getBoundingClientRect()]
      // Whole and clear of both faded edges, it stays where the finger found it.
      if (key.left < place.left + 40 || key.right > place.right - 40)
        row.scrollLeft += key.left + key.width / 2 - (place.left + place.width / 2)
    }
    edges()
  }
  const size = new ResizeObserver(settle)
  const watch = () => {
    size.observe(row)
    for (const key of row.children) size.observe(key)
  }
  const changes = new MutationObserver((records) => {
    // Of several that stay down, the one just pressed.
    const pressed = records.findLast(
      ({ type, target }) => type === 'attributes' && (target as Element).matches(chosenOne),
    )?.target as Element | undefined
    if (records.some(({ type }) => type === 'childList')) watch()
    if (pressed) chosen = pressed
    else if (!chosen?.isConnected) chosen = row.querySelector(chosenOne)
    else return edges()
    settle()
  })
  changes.observe(row, { subtree: true, childList: true, attributeFilter: states })
  row.addEventListener('scroll', edges, { passive: true })
  watch()
  settle()
  return () => {
    size.disconnect()
    changes.disconnect()
    row.removeEventListener('scroll', edges)
  }
}
