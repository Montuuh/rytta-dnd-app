import { describe, expect, it } from 'vitest'
import { dismissNotice, foldArrivals, initialNotice } from './fold'
import { row } from './test-rows'

const at = (minute: number) => `2026-12-14T20:${String(minute).padStart(2, '0')}:00Z`
const closed = { trayOpen: false }

describe('the notice that folds arrivals', () => {
  it('only sets the starting point on the first look', () => {
    const old = row('gold_changed', { updated_at: at(1) })
    const { state, notice } = foldArrivals(initialNotice, [old], closed)
    expect(notice).toBeNull()
    expect(state.since).toBe(at(1))
  })

  it('shows one arrival by itself, then folds the next ones into a count', () => {
    const first = row('gold_changed', { updated_at: at(1) })
    let { state } = foldArrivals(initialNotice, [first], closed)
    const loot = row('item_received', { updated_at: at(2) })
    let result = foldArrivals(state, [loot, first], closed)
    expect(result.notice).toEqual({ kind: 'one', row: loot })
    state = result.state
    const quest = row('quest_revealed', { updated_at: at(3) })
    const level = row('level_available', { updated_at: at(3) })
    result = foldArrivals(state, [quest, level, loot, first], closed)
    expect(result.notice).toMatchObject({
      kind: 'many',
      count: 3,
      text: { key: 'news.notice.many', params: { count: 3 } },
    })
  })

  it('counts a row folded again on the server once', () => {
    const loot = row('item_received', { updated_at: at(2) })
    const { state } = foldArrivals({ since: at(1), arrivals: [], open: false }, [loot], closed)
    const again = { ...loot, updated_at: at(4) }
    expect(foldArrivals(state, [again], closed).notice).toEqual({ kind: 'one', row: again })
  })

  it('starts a new notice after a dismissal and stays quiet while the tray is open', () => {
    const start = { since: at(1), arrivals: [], open: false }
    const loot = row('item_received', { updated_at: at(2) })
    const shown = foldArrivals(start, [loot], closed).state
    const next = row('gold_changed', { updated_at: at(3) })
    expect(foldArrivals(dismissNotice(shown), [next, loot], closed).notice).toEqual({
      kind: 'one',
      row: next,
    })
    const open = foldArrivals(shown, [next, loot], { trayOpen: true })
    expect(open.notice).toBeNull()
    expect(open.state).toEqual({ since: at(3), arrivals: [], open: false })
  })

  it('skips seen, undone and self-toasting kinds', () => {
    const start = { since: at(1), arrivals: [], open: false }
    const rows = [
      row('gold_changed', { updated_at: at(2), seen: true }),
      row('gold_changed', { updated_at: at(2), undone: true }),
      row('trade_invited', { updated_at: at(2) }),
    ]
    const result = foldArrivals(start, rows, closed)
    expect(result.notice).toBeNull()
    expect(result.state.since).toBe(at(2))
  })

  it('drops from the count what another device already saw', () => {
    const start = { since: at(1), arrivals: [], open: false }
    const a = row('gold_changed', { updated_at: at(2) })
    const b = row('quest_revealed', { updated_at: at(2) })
    const shown = foldArrivals(start, [a, b], closed).state
    const c = row('shop_opened', { updated_at: at(3) })
    const result = foldArrivals(shown, [c, { ...a, seen: true }, b], closed)
    expect(result.notice).toMatchObject({ kind: 'many', count: 2 })
  })

  it('leaves out what a card tells at the moment', () => {
    const start = { since: at(1), arrivals: [], open: false }
    const left = row('stash_left', { updated_at: at(2) })
    const gold = row('quest_revealed', { updated_at: at(2) })
    const options = { ...closed, carded: [left.id] }
    expect(foldArrivals(start, [left], options)).toMatchObject({
      notice: null,
      state: { since: at(2) },
    })
    expect(foldArrivals(start, [left, gold], options).notice).toMatchObject({
      kind: 'one',
      row: { id: gold.id },
    })
  })
})
