import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetDeviceData, unsentDeviceData } from './device-data'

function memoryStorage(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries))
  return {
    get length() {
      return map.size
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    removeItem: (key: string) => void map.delete(key),
  }
}

describe('forgetDeviceData', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('takes the live notes, chapter drafts and summaries away and keeps the rest', () => {
    const deleteDatabase = vi.fn()
    const storage = memoryStorage({
      'rytta:live-notes:u1:c1': '[]',
      'rytta.book.draft.u1.ch1': '{}',
      'rytta.book.summary.u1.c1.e3': '{}',
      'rytta.session.close.u1.c1': '{}',
      'rytta.book.notes': 'on',
    })
    vi.stubGlobal('indexedDB', { deleteDatabase })
    vi.stubGlobal('localStorage', storage)
    expect(unsentDeviceData()).toBe(true)
    forgetDeviceData()
    expect(unsentDeviceData()).toBe(false)
    expect(storage.getItem('rytta:live-notes:u1:c1')).toBeNull()
    expect(storage.getItem('rytta.book.draft.u1.ch1')).toBeNull()
    expect(storage.getItem('rytta.book.summary.u1.c1.e3')).toBeNull()
    expect(storage.getItem('rytta.session.close.u1.c1')).toBeNull()
    expect(storage.getItem('rytta.book.notes')).toBe('on')
    expect(deleteDatabase).toHaveBeenCalledWith('rytta-live-notes')
  })
})
