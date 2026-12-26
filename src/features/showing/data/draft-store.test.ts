import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetDeviceData } from '@/shared/lib/device-data'
import { emptyDraft } from '../domain/draft'
import { dropDraft, loadDraft, saveDraft } from './draft-store'

const wanted = 'Se busca'
const draft = { ...emptyDraft(wanted), body: 'Corred.' }
const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  vi.stubGlobal('localStorage', {
    get length() {
      return kept.size
    },
    key: (at: number) => [...kept.keys()][at] ?? null,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('the draft on this device', () => {
  it('is of one person and one campaign, until it has been shown', () => {
    saveDraft('u1', 'c1', draft, wanted)
    expect([...kept.keys()]).toEqual(['rytta.show.draft.u1.c1'])
    expect(loadDraft('u1', 'c1', wanted)).toEqual(draft)
    expect(loadDraft('u2', 'c1', wanted)).toEqual(emptyDraft(wanted))
    dropDraft('u1', 'c1')
    expect(loadDraft('u1', 'c1', wanted)).toEqual(emptyDraft(wanted))
  })
  it('goes when it is emptied and when signing out', () => {
    saveDraft('u1', 'c1', draft, wanted)
    saveDraft('u1', 'c1', emptyDraft(wanted), wanted)
    expect(kept.size).toBe(0)
    saveDraft('u1', 'c1', draft, wanted)
    forgetDeviceData()
    expect(kept.size).toBe(0)
  })
})
