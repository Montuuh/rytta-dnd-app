import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { searchStore } from './search-store'
import { focusOrder, type FocusCause, type FocusTarget } from './shell'

export const triggerSelector = '[data-search-trigger]'
export const catcherSelector = '[data-search-catcher]'
export const fieldSelector = '[data-search-field]'
/** Where focus may be while the search is open: in it, over it, or in a notice. */
const allowed = `[role="dialog"], .mantine-Notifications-root, ${catcherSelector}`
/** The search and a rule opened over it: both may be leaving. */
const leaving = '.sx-content, .gl-sheet-content'

const element = (selector: string) => document.querySelector<HTMLElement>(selector)

/**
 * Applies `focusOrder` to the page: at once, before the sheet unmounts, and again until the
 * target holds it (the sheet's own trap can still answer late).
 */
export function moveFocus(event: FocusCause) {
  const { opener } = searchStore.get()
  const find = (target: FocusTarget): HTMLElement | null => {
    switch (target) {
      case 'opener':
        return opener?.isConnected ? opener : null
      case 'trigger':
        return element(triggerSelector)
      case 'main':
        return element('#main-content')
      case 'field':
        return element(fieldSelector)
    }
  }
  const resolve = () => {
    // Opened again before the last return ended: the new field keeps focus.
    if (event !== 'stayed' && searchStore.get().shell.open) return null
    for (const target of focusOrder(event)) {
      const found = find(target)
      if (found) return found
    }
    return null
  }
  resolve()?.focus({ preventScroll: true })
  if (event !== 'stayed') focusWhenReady(resolve, { preventScroll: true, leaving })
}

/**
 * A page that is still arriving gives focus to its own content, also when the search was opened
 * again over it: while it is open the field takes focus back. Returns the function that stops it.
 */
export function holdFocus() {
  const onFocusIn = ({ target }: FocusEvent) => {
    if (!searchStore.get().shell.open || !(target instanceof Element)) return
    if (!target.closest(allowed) && !element('.gl-sheet-content')) moveFocus('stayed')
  }
  document.addEventListener('focusin', onFocusIn)
  return () => document.removeEventListener('focusin', onFocusIn)
}
