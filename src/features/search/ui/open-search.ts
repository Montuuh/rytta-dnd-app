import { closeOnEscapeWhileOpening } from '@/shared/ui/escape-while-opening'
import { openerOf } from '@/shared/ui/opener'
import { catcherSelector, moveFocus } from './move-focus'
import { searchStore } from './search-store'

let stopEscape = () => {}

function endSearch(how: 'closed' | 'left') {
  stopEscape()
  if (!searchStore.get().shell.open) return
  searchStore.send({ type: 'close' })
  moveFocus(how)
}
/** The reader stays where they were. Safe to call twice. */
export const closeSearch = () => endSearch('closed')
/** A result takes the reader to another screen. */
export const leaveSearch = () => endSearch('left')

/**
 * Opens the search from a touch or a key. The field takes a moment to be there, so a hidden one
 * takes focus inside the same event: iOS raises the keyboard only for a field focused by the
 * touch itself, and what is typed meanwhile is not lost. The real field takes over when it mounts.
 */
export function openSearch() {
  if (searchStore.get().shell.open) return
  stopEscape()
  searchStore.open(openerOf())
  document.querySelector<HTMLElement>(catcherSelector)?.focus({ preventScroll: true })
  stopEscape = closeOnEscapeWhileOpening(closeSearch)
}
