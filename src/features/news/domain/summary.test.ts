import { describe, expect, it } from 'vitest'
import { emptySummary } from './news'
import {
  afterCardShown,
  afterMarkSeen,
  afterModuleSeen,
  mergeWhileMarking,
  rowsAfterCardShown,
  updateSummary,
} from './summary'
import { campaignId, id, row } from './test-rows'

const summary = (unseen: number, cards = 0) => ({
  ...emptySummary(campaignId),
  unseen,
  cards,
  modules: ['inventory' as const, 'quests' as const],
})

describe('optimistic counts', () => {
  it('takes off only what the tray showed and keeps later arrivals', () => {
    const shown = [
      row('gold_changed', { updated_at: '2026-12-14T20:00:00Z' }),
      row('quest_revealed', { updated_at: '2026-12-14T20:01:00Z' }),
    ]
    const later = row('item_received', { updated_at: '2026-12-14T20:05:00Z' })
    expect(afterMarkSeen(summary(3), [...shown, later], '2026-12-14T20:01:00Z').unseen).toBe(1)
  })

  it('never goes below what is known to stay unseen, nor below zero', () => {
    const later = [
      row('gold_changed', { updated_at: '2026-12-14T21:00:00Z' }),
      row('gold_changed', { updated_at: '2026-12-14T21:01:00Z' }),
    ]
    const shown = [
      row('gold_changed', { updated_at: '2026-12-14T20:00:00Z' }),
      row('gold_changed', { updated_at: '2026-12-14T20:00:00Z' }),
    ]
    // The summary is older than the list: it counts 2, the cache knows 4 unseen.
    expect(afterMarkSeen(summary(2), [...shown, ...later], '2026-12-14T20:30:00Z').unseen).toBe(2)
    expect(afterMarkSeen(summary(0), shown, '2026-12-14T20:30:00Z').unseen).toBe(0)
  })

  it('does not count seen, undone or duplicated rows and leaves the count without a list', () => {
    const loot = row('item_received', { updated_at: '2026-12-14T20:00:00Z' })
    const rows = [
      loot,
      loot,
      row('gold_changed', { updated_at: '2026-12-14T20:00:00Z', seen: true }),
      row('gold_changed', { updated_at: '2026-12-14T20:00:00Z', undone: true }),
    ]
    expect(afterMarkSeen(summary(4), rows, '2026-12-14T20:00:00Z').unseen).toBe(3)
    expect(afterMarkSeen(summary(4), undefined, '2026-12-14T20:00:00Z').unseen).toBe(4)
  })

  it('clears one module dot', () => {
    expect(afterModuleSeen(summary(1), 'quests').modules).toEqual(['inventory'])
  })

  it('takes the card rows off the cards and the unseen count', () => {
    const a = row('item_received')
    const b = row('item_received', { seen: true })
    const c = row('item_received', { card_pending: false })
    const after = afterCardShown(summary(3, 2), [a, b, c], [a.id, b.id, id(999)])
    expect(after).toMatchObject({ cards: 0, unseen: 2 })
    expect(afterCardShown(summary(3, 2), undefined, [a.id])).toMatchObject({ cards: 2, unseen: 3 })
    expect(rowsAfterCardShown([a, c], [a.id])[0]).toMatchObject({ card_pending: false, seen: true })
  })

  it('keeps the cached entry of a campaign being marked', () => {
    const other = { ...emptySummary(id(77)), unseen: 5 }
    const cached = [summary(0), other]
    const fetched = [summary(3), { ...other, unseen: 6 }]
    expect(mergeWhileMarking(fetched, cached, new Set([campaignId]))).toEqual([
      summary(0),
      { ...other, unseen: 6 },
    ])
    expect(mergeWhileMarking(fetched, cached, new Set())).toEqual(fetched)
    expect(mergeWhileMarking(fetched, undefined, new Set([campaignId]))).toEqual(fetched)
    expect(updateSummary(cached, id(77), (entry) => ({ ...entry, unseen: 0 }))[1]?.unseen).toBe(0)
  })
})
