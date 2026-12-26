import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dropPendingMark, pendingMarks, savePendingMark } from './pending-mark'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
})
const user = '00000000-0000-4000-8000-000000000001'
const campaign = '00000000-0000-4000-8000-000000000002'
const other = '00000000-0000-4000-8000-000000000003'
const at = (minute: number) => `2026-12-14T20:${String(minute).padStart(2, '0')}:00Z`

describe('marks kept until delivered', () => {
  beforeEach(() => store.clear())
  it('keeps the newest point per campaign and forgets it once sent', () => {
    savePendingMark(user, { campaignId: campaign, until: at(3) })
    savePendingMark(user, { campaignId: campaign, until: at(1) })
    savePendingMark(user, { campaignId: other, until: at(2) })
    expect(pendingMarks(user)).toHaveLength(2)
    expect(pendingMarks(user)).toEqual(
      expect.arrayContaining([
        { campaignId: other, until: at(2) },
        { campaignId: campaign, until: at(3) },
      ]),
    )
    dropPendingMark(user, { campaignId: campaign, until: at(3) })
    expect(pendingMarks(user)).toEqual([{ campaignId: other, until: at(2) }])
    dropPendingMark(user, { campaignId: other, until: at(2) })
    expect(store.size).toBe(0)
  })
  it('keeps a newer mark when an older one is delivered, and survives bad data', () => {
    savePendingMark(user, { campaignId: campaign, until: at(5) })
    dropPendingMark(user, { campaignId: campaign, until: at(3) })
    expect(pendingMarks(user)).toHaveLength(1)
    store.set(`rytta:news-pending:${user}`, '{nope')
    expect(pendingMarks(user)).toEqual([])
  })
})
