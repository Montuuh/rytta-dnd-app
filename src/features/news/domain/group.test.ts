import { describe, expect, it } from 'vitest'
import { flattenPages, groupNews, localDay, shownUntil } from './group'
import { id, row } from './test-rows'

const session = { id: id(300), episode: 7, opened_at: '2026-12-14T18:00:00Z' }

describe('grouping the tray', () => {
  it('groups by session when present, else by local day, newest first', () => {
    const rows = [
      row('gold_changed', { updated_at: '2026-12-12T09:00:00Z' }),
      row('item_received', { updated_at: '2026-12-14T21:00:00Z', session }),
      row('quest_revealed', { updated_at: '2026-12-15T08:00:00Z' }),
      row('level_available', { updated_at: '2026-12-14T19:00:00Z', session }),
      row('shop_opened', { updated_at: '2026-12-12T10:00:00Z' }),
    ]
    const groups = groupNews(rows, 'UTC')
    expect(groups.map((group) => group.key)).toEqual([
      'day:2026-12-15',
      `session:${session.id}`,
      'day:2026-12-12',
    ])
    expect(groups[1]?.rows.map((entry) => entry.kind)).toEqual(['item_received', 'level_available'])
    expect(groups[2]?.rows.map((entry) => entry.kind)).toEqual(['shop_opened', 'gold_changed'])
    expect(groups[1]).toMatchObject({ kind: 'session', episode: 7 })
  })

  it('puts the same instant on different days by time zone, across midnight', () => {
    const late = row('gold_changed', { updated_at: '2026-12-14T23:30:00Z' })
    const early = row('gold_changed', { updated_at: '2026-12-15T00:30:00Z' })
    expect(groupNews([late, early], 'UTC')).toHaveLength(2)
    // Madrid is UTC+1 in December: both are on the 15th.
    expect(groupNews([late, early], 'Europe/Madrid').map((group) => group.key)).toEqual([
      'day:2026-12-15',
    ])
    // New York is UTC-5: both are on the 14th.
    expect(localDay('2026-12-15T00:30:00Z', 'America/New_York')).toBe('2026-12-14')
  })

  it('keeps the newest copy of a row that folded while paging', () => {
    const first = row('item_received', { updated_at: '2026-12-14T20:00:00Z' })
    const folded = { ...first, updated_at: '2026-12-14T20:05:00Z' }
    const flat = flattenPages([{ rows: [folded] }, { rows: [first] }])
    expect(flat).toHaveLength(1)
    expect(flat[0]?.updated_at).toBe('2026-12-14T20:05:00Z')
  })

  it('marks up to the newest update shown, keeping its exact text', () => {
    expect(shownUntil([])).toBeNull()
    expect(
      shownUntil([
        row('gold_changed', { updated_at: '2026-12-14T20:00:00.000001+00:00' }),
        row('gold_changed', { updated_at: '2026-12-14T21:00:00.123456+00:00' }),
      ]),
    ).toBe('2026-12-14T21:00:00.123456+00:00')
  })
})
