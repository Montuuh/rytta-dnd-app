import { describe, expect, it } from 'vitest'
import { lootCardWanted, pickLootCard } from './card'
import { emptySummary } from './news'
import { campaignId, id, row } from './test-rows'

const start = Date.parse('2026-12-15T10:00:00Z')
const before = (hour: number) => `2026-12-15T0${hour}:00:00Z`
const items = (n: number) =>
  Array.from({ length: n }, (_, at) => ({
    event_id: id(100 + at),
    name: `Objeto ${at}`,
    quantity: 1,
  }))

describe('the one-time loot card', () => {
  it('is looked for only by an online Player outside combat with cards waiting', () => {
    const summary = { ...emptySummary(campaignId), cards: 1 }
    const player = { player: true, combatLive: false, online: true }
    expect(lootCardWanted(summary, player)).toBe(true)
    expect(lootCardWanted(summary, { ...player, combatLive: true })).toBe(false)
    expect(lootCardWanted(summary, { ...player, player: false })).toBe(false)
    expect(lootCardWanted(summary, { ...player, online: false })).toBe(false)
    expect(lootCardWanted(emptySummary(campaignId), player)).toBe(false)
    expect(lootCardWanted(undefined, player)).toBe(false)
  })

  it('shows the newest loot from before the app started, counting the rest', () => {
    const older = row('item_received', {
      created_at: before(7),
      payload: { items: items(2), more: 1 },
    })
    const newest = row('item_received', { created_at: before(9), payload: { items: items(2) } })
    const card = pickLootCard([older, newest], start)
    expect(card?.row.id).toBe(newest.id)
    expect(card?.more).toBe(1 + 3)
    expect(card?.ids).toEqual([newest.id, older.id])
  })

  it('ignores loot that arrived after the start, undone, already shown or other kinds', () => {
    expect(
      pickLootCard(
        [
          row('item_received', { created_at: '2026-12-15T11:00:00Z' }),
          row('item_received', { created_at: before(8), undone: true }),
          row('item_received', { created_at: before(8), card_pending: false }),
          row('item_received', { created_at: before(8), payload: { items: [] } }),
          row('gold_changed', { created_at: before(8) }),
        ],
        start,
      ),
    ).toBeNull()
  })

  it('stands for at most 20 rows', () => {
    const many = Array.from({ length: 25 }, () => row('item_received', { created_at: before(8) }))
    expect(pickLootCard(many, start)?.ids).toHaveLength(20)
  })

  it('leads with what still stands of a delivery undone in part', () => {
    const loot = row('item_received', {
      created_at: before(8),
      payload: {
        items: [
          { event_id: id(1), name: 'Quitada', quantity: 1, undone: true },
          { event_id: id(2), name: 'Cuerda', quantity: 1 },
        ],
        more: 2,
        more_undone: 2,
      },
    })
    const card = pickLootCard([loot], start)
    expect(card?.more).toBe(0)
    const gone = row('item_received', {
      created_at: before(8),
      payload: { items: [{ event_id: id(3), name: 'X', quantity: 1, undone: true }] },
    })
    expect(pickLootCard([gone], start)).toBeNull()
  })
})
