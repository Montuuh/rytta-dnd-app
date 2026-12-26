/** The overlay a definition was opened from (the campaign search), so the sheet can go back to it. */
export type SheetOrigin = {
  /** The back row, as read: "Resultados de «agarrado»". */
  label: string
  /** Closes that overlay as well: the close button and leaving for the page end both. */
  closeAll: () => void
}

/** The definitions open one over another, and the overlay under the first one, if any. */
export type SheetStack = { ids: readonly string[]; origin: SheetOrigin | null }
export type SheetAction =
  | { type: 'open'; id: string; origin?: SheetOrigin }
  | { type: 'back' }
  /** Every definition, or only one that no longer exists. */
  | { type: 'close'; id?: string }

export const closedSheet: SheetStack = { ids: [], origin: null }
const deepest = 12

const withIds = (stack: SheetStack, ids: readonly string[]): SheetStack =>
  ids.length > 0 ? { ...stack, ids } : closedSheet

export function sheetReducer(stack: SheetStack, action: SheetAction): SheetStack {
  switch (action.type) {
    case 'open': {
      if (stack.ids.at(-1) === action.id) return stack
      return {
        ids: [...stack.ids, action.id].slice(-deepest),
        // A term touched inside a definition keeps the way back of the first one.
        origin: stack.ids.length > 0 ? stack.origin : (action.origin ?? null),
      }
    }
    case 'back':
      return withIds(stack, stack.ids.slice(0, -1))
    case 'close':
      return withIds(stack, action.id ? stack.ids.filter((id) => id !== action.id) : [])
  }
}

/** Escape closes the sheet, or goes one step back when it was opened over another overlay. */
export const escapeAction = (stack: SheetStack): SheetAction =>
  stack.origin ? { type: 'back' } : { type: 'close' }
