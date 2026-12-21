import { shownUntil } from './group'
import type { NewsRow } from './news'

/**
 * One truth for an opening of the tray: which rows it presents as new, what the bell says while
 * it is open, what it marks as seen, and where focus goes after each action. The screens render
 * from these functions only.
 *
 * The rule (N7): an opening shows as new every unseen row it reads, on any page and also what
 * arrives while it is open, and the bell counts exactly those rows meanwhile. Closing marks them
 * seen (the server marks by time, so marking at opening would mark the next page unread); from
 * then the bell shows the server's count again.
 */
export type TrayState = {
  open: boolean
  /** This opening has read the list (a warm cache may still say "unseen" for marked rows). */
  read: boolean
  /** Rows presented as new in this opening, in the order they were first seen unseen. */
  newIds: readonly string[]
  /** The newest point this opening already marked seen (when the page was hidden). */
  sent: string | null
}
export const closedTray: TrayState = { open: false, read: false, newIds: [], sent: null }

export type TrayEvent =
  | { type: 'open' }
  /** A read made during this opening: every loaded page, flattened. */
  | { type: 'read'; rows: readonly NewsRow[] }
  | { type: 'close' }
  /** A mark up to `until` was sent while the tray stays open (the page was hidden). */
  | { type: 'sent'; until: string }

const counts = (row: NewsRow) => !row.seen && !row.undone

export function trayReducer(state: TrayState, event: TrayEvent): TrayState {
  switch (event.type) {
    case 'open':
      return { open: true, read: false, newIds: [], sent: null }
    case 'sent':
      return state.open ? { ...state, sent: event.until } : state
    case 'close':
      return closedTray
    case 'read': {
      if (!state.open) return state
      const present = new Set(event.rows.map((row) => row.id))
      // An undone row stops counting; a row that left the list (hidden again) goes too.
      const undone = new Set(event.rows.filter((row) => row.undone).map((row) => row.id))
      const kept = state.newIds.filter((id) => present.has(id) && !undone.has(id))
      const added = event.rows
        .filter((row) => counts(row) && !kept.includes(row.id))
        .map((row) => row.id)
      const newIds = [...kept, ...added]
      if (state.read && newIds.length === state.newIds.length && added.length === 0) return state
      return { ...state, read: true, newIds }
    }
  }
}

/** Whether a row carries the "new" mark in this opening. */
export const isNewInTray = (state: TrayState, id: string) => state.newIds.includes(id)

/** What the bell says: the tray's new rows while it is open, the server's count otherwise. */
export const bellUnseen = (state: TrayState, serverUnseen: number) =>
  state.open && state.read ? state.newIds.length : serverUnseen

/**
 * What closing this opening marks seen: up to the newest row shown, when some shown row is still
 * unseen on the server and that point was not already sent. Null when nothing to send.
 */
export function markToSend(rows: readonly NewsRow[], alreadySent: string | null): string | null {
  if (!rows.some(counts)) return null
  const until = shownUntil(rows)
  if (!until) return null
  if (alreadySent !== null && Date.parse(until) <= Date.parse(alreadySent)) return null
  return until
}

/**
 * What to mark when this opening ends: closing, the page hidden (reload, app switched or killed)
 * or the layer leaving. Only an opening that has read its rows marks, and never twice the same.
 */
export const markOnEnd = (state: TrayState, rows: readonly NewsRow[] | undefined) =>
  state.open && state.read && rows ? markToSend(rows, state.sent) : null

/** Where focus goes after a Player's action on the news screens. */
export type FocusAction =
  | { type: 'tray-closed' }
  | { type: 'row-opened' }
  | { type: 'card-kept' }
  | { type: 'card-viewed' }
  | { type: 'more-loaded'; firstNewRow: string | null }
export type FocusTarget =
  | { kind: 'opener' }
  | { kind: 'bell' }
  | { kind: 'main' }
  | { kind: 'row'; id: string }
  | { kind: 'end' }

/**
 * The first target that exists wins, so focus never rests on the page: the control that opened
 * the tray, else the bell, else the main content.
 */
export function focusAfter(
  action: FocusAction,
  present: { opener: boolean; bell: boolean },
): FocusTarget {
  const back: FocusTarget = present.opener
    ? { kind: 'opener' }
    : present.bell
      ? { kind: 'bell' }
      : { kind: 'main' }
  switch (action.type) {
    case 'tray-closed':
      return back
    case 'card-kept':
      // The card opens by itself, with no opener: back to the bell, or the page's content.
      return present.bell ? { kind: 'bell' } : { kind: 'main' }
    case 'row-opened':
    case 'card-viewed':
      // The page changes inside the same main region: focus it before the overlay goes, so it
      // never rests on the page while the route changes.
      return { kind: 'main' }
    case 'more-loaded':
      return action.firstNewRow ? { kind: 'row', id: action.firstNewRow } : { kind: 'end' }
  }
}
