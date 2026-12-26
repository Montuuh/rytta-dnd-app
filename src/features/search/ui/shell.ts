import type { SearchKind } from '../domain/types'

/** One opening of the search: what was typed, unfolded and picked with the arrows. */
export type ShellState = {
  open: boolean
  query: string
  /** Groups opened in full with "Ver los N". */
  expanded: readonly SearchKind[]
  /** Every action of a turn, not only the common ones. */
  allActions: boolean
  /** The option the arrows or the pointer picked; null is the first one. */
  active: string | null
  /** The arrows are in use, so the picked option is drawn on touch screens too. */
  keys: boolean
}
export const closedShell: ShellState = {
  open: false,
  query: '',
  expanded: [],
  allActions: false,
  active: null,
  keys: false,
}

export type ShellEvent =
  | { type: 'open' }
  /** The words stay while the sheet leaves; `gone` drops them. */
  | { type: 'close' }
  | { type: 'gone' }
  /** Typed, or one of the last searches run again. */
  | { type: 'type'; query: string }
  /** `next` is the first row it brings: the row that asked for it is gone. */
  | { type: 'expand'; kind: SearchKind; next: string | null }
  | { type: 'all-actions'; next: string | null }
  | { type: 'pick'; id: string; keys: boolean }

export function shellReducer(state: ShellState, event: ShellEvent): ShellState {
  switch (event.type) {
    case 'open':
      return state.open ? state : { ...closedShell, open: true }
    case 'close':
      return state.open ? { ...state, open: false } : state
    case 'gone':
      return state.open ? state : closedShell
    case 'type':
      if (!state.open || event.query === state.query) return state
      return { ...closedShell, open: true, query: event.query, keys: state.keys }
    case 'expand':
      if (state.expanded.includes(event.kind)) return state
      return { ...state, expanded: [...state.expanded, event.kind], active: event.next }
    case 'all-actions':
      return state.allActions ? state : { ...state, allActions: true, active: event.next }
    case 'pick':
      if (state.active === event.id && state.keys === event.keys) return state
      return { ...state, active: event.id, keys: event.keys }
  }
}

/** Where the arrows, Home and End lead from the picked option; null for any other key. */
export function stepTo(key: string, at: number, count: number): number | null {
  if (count === 0) return null
  // Nothing picked yet: up enters from the end.
  if (at < 0 && key === 'ArrowUp') return count - 1
  switch (key) {
    case 'ArrowDown':
      return (at + 1) % count
    case 'ArrowUp':
      return (at - 1 + count) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/**
 * How tall the sheet is on a phone, from the height the keyboard leaves in sight: a strip of the
 * page stays above it, unless there is so little that the results need it all. With the keyboard
 * up the strip is the least that still shows the page is there.
 */
export function sheetHeight({ height, inset }: { height: number; inset: number }): number {
  if (height < 420) return height
  return inset > 0 ? height - 50 : Math.round(height * 0.85)
}

/**
 * Whether so little height is left, counted in the reader's own text size, that a pinned row would
 * take the place of the answer.
 */
export const isTight = (height: number, text = rootText()) => height < 26 * text
const rootText = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16

/** What happened that leaves focus somewhere else. */
export type FocusCause =
  /** The search is over and the reader stays: Escape, Back, the crosses, a touch outside. */
  | 'closed'
  /** A result, or the glossary page, takes the reader to another screen. */
  | 'left'
  /** The search changed under the reader's hand: a last search run, the list cleared, a retry. */
  | 'stayed'
export type FocusTarget = 'opener' | 'trigger' | 'main' | 'field'

/** The first of these that exists takes focus, so it never rests on the page. */
export function focusOrder(event: FocusCause): readonly FocusTarget[] {
  switch (event) {
    case 'closed':
      return ['opener', 'trigger', 'main']
    case 'left':
      return ['main']
    case 'stayed':
      return ['field']
  }
}
