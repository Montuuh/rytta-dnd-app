import { createContext, useContext } from 'react'

/**
 * Inside a block sheet (a Mantine Drawer that locks the page scroll), a select's list stays in the
 * sheet instead of a portal on the page: on Android touch the portal list and the sheet's scroll
 * lock moved the sheet up and down without end.
 */
export const SheetLayer = createContext(false)
export function useSheetCombobox() {
  return { withinPortal: !useContext(SheetLayer) }
}
