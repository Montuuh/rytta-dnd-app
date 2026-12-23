const fields = 'input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable]'

/** Something the person may be using: a field, or an open dialog, sheet or menu. */
export const inUse = (): boolean =>
  document.activeElement?.matches(fields) === true ||
  [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"]')].some(
    (overlay) => overlay.getClientRects().length > 0,
  )
