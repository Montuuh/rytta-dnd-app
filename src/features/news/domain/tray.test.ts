import { describe, expect, it } from 'vitest'
import {
  bellUnseen,
  closedTray,
  focusAfter,
  isNewInTray,
  markOnEnd,
  markToSend,
  trayReducer,
  type TrayState,
} from './tray'
import { row } from './test-rows'

const at = (minute: number) => `2026-12-14T20:${String(minute).padStart(2, '0')}:00Z`
const opened = trayReducer(closedTray, { type: 'open' })

describe('one opening of the tray', () => {
  it('waits for its own read, then presents the unseen rows as new and the bell counts them', () => {
    const a = row('gold_changed', { updated_at: at(1) })
    const b = row('quest_revealed', { updated_at: at(2), seen: true })
    expect(bellUnseen(opened, 3)).toBe(3)
    const read = trayReducer(opened, { type: 'read', rows: [b, a] })
    expect(isNewInTray(read, a.id)).toBe(true)
    expect(isNewInTray(read, b.id)).toBe(false)
    expect(bellUnseen(read, 0)).toBe(1)
  })

  it('keeps the marks when the next read says seen, and adds what arrives while open', () => {
    const a = row('gold_changed', { updated_at: at(1) })
    let state: TrayState = trayReducer(opened, { type: 'read', rows: [a] })
    state = trayReducer(state, { type: 'read', rows: [{ ...a, seen: true }] })
    expect(state.newIds).toEqual([a.id])
    const later = row('item_received', { updated_at: at(5) })
    state = trayReducer(state, { type: 'read', rows: [later, { ...a, seen: true }] })
    expect(state.newIds).toEqual([a.id, later.id])
    expect(bellUnseen(state, 1)).toBe(2)
  })

  it('marks rows of a second page that are unseen', () => {
    const first = row('gold_changed', { updated_at: at(9) })
    const older = row('gold_changed', { updated_at: at(1) })
    let state = trayReducer(opened, { type: 'read', rows: [first] })
    state = trayReducer(state, { type: 'read', rows: [first, older] })
    expect(state.newIds).toEqual([first.id, older.id])
  })

  it('drops a row undone or hidden again while open', () => {
    const a = row('gold_changed', { updated_at: at(1) })
    const b = row('quest_revealed', { updated_at: at(2) })
    let state = trayReducer(opened, { type: 'read', rows: [b, a] })
    state = trayReducer(state, { type: 'read', rows: [{ ...a, undone: true }] })
    expect(state.newIds).toEqual([])
    expect(bellUnseen(state, 0)).toBe(0)
  })

  it('ignores reads while closed and goes back to the server count when closed', () => {
    const a = row('gold_changed')
    expect(trayReducer(closedTray, { type: 'read', rows: [a] })).toBe(closedTray)
    const read = trayReducer(opened, { type: 'read', rows: [a] })
    expect(bellUnseen(trayReducer(read, { type: 'close' }), 0)).toBe(0)
  })

  it('marks up to the newest row shown, once per new point, and only when something is unseen', () => {
    const a = row('gold_changed', { updated_at: at(1) })
    const b = row('quest_revealed', { updated_at: at(3) })
    expect(markToSend([b, a], null)).toBe(at(3))
    expect(markToSend([b, a], at(3))).toBeNull()
    expect(
      markToSend(
        [
          { ...b, seen: true },
          { ...a, seen: true },
        ],
        null,
      ),
    ).toBeNull()
    const later = row('item_received', { updated_at: at(5) })
    expect(markToSend([later, { ...b, seen: true }], at(3))).toBe(at(5))
  })
})

describe('when an opening ends', () => {
  const a = row('gold_changed', { updated_at: at(1) })
  const b = row('quest_revealed', { updated_at: at(3) })
  it('marks what it read, on close or when the page is hidden, never twice', () => {
    const read = trayReducer(opened, { type: 'read', rows: [b, a] })
    expect(markOnEnd(read, [b, a])).toBe(at(3))
    const sent = trayReducer(read, { type: 'sent', until: at(3) })
    expect(markOnEnd(sent, [b, a])).toBeNull()
    const later = row('item_received', { updated_at: at(5) })
    const grown = trayReducer(sent, { type: 'read', rows: [later, b, a] })
    expect(grown.newIds).toEqual([b.id, a.id, later.id])
    expect(markOnEnd(grown, [later, b, a])).toBe(at(5))
  })
  it('marks nothing before its own read, when closed or without rows', () => {
    expect(markOnEnd(opened, [a])).toBeNull()
    expect(markOnEnd(closedTray, [a])).toBeNull()
    expect(markOnEnd(trayReducer(opened, { type: 'read', rows: [a] }), undefined)).toBeNull()
    expect(trayReducer(closedTray, { type: 'sent', until: at(1) })).toBe(closedTray)
  })
})

describe('where focus goes', () => {
  const all = { opener: true, bell: true }
  it('returns to the opener, else the bell, else the main content when the tray closes', () => {
    expect(focusAfter({ type: 'tray-closed' }, all)).toEqual({ kind: 'opener' })
    expect(focusAfter({ type: 'tray-closed' }, { opener: false, bell: true })).toEqual({
      kind: 'bell',
    })
    expect(focusAfter({ type: 'tray-closed' }, { opener: false, bell: false })).toEqual({
      kind: 'main',
    })
  })
  it('goes to the bell after the loot card, or main without one', () => {
    expect(focusAfter({ type: 'card-kept' }, all)).toEqual({ kind: 'bell' })
    expect(focusAfter({ type: 'card-kept' }, { opener: false, bell: false })).toEqual({
      kind: 'main',
    })
  })
  it('focuses the main region before a row or "Ver" changes the page', () => {
    expect(focusAfter({ type: 'row-opened' }, all)).toEqual({ kind: 'main' })
    expect(focusAfter({ type: 'card-viewed' }, all)).toEqual({ kind: 'main' })
  })
  it('lands on the first row of the page "Ver más" brought, or the end line', () => {
    expect(focusAfter({ type: 'more-loaded', firstNewRow: 'x' }, all)).toEqual({
      kind: 'row',
      id: 'x',
    })
    expect(focusAfter({ type: 'more-loaded', firstNewRow: null }, all)).toEqual({ kind: 'end' })
  })
})
