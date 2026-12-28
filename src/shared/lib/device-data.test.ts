import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearDevice,
  forgetDeviceData,
  readDevice,
  unsentDeviceData,
  writeDevice,
} from './device-data'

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
      'rytta.show.draft.u1.c1': '{}',
      'rytta.cheat.note.u1.c1': '{}',
      'rytta.loot.u1.c1': '{}',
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
    expect(storage.getItem('rytta.show.draft.u1.c1')).toBeNull()
    expect(storage.getItem('rytta.cheat.note.u1.c1')).toBeNull()
    expect(storage.getItem('rytta.loot.u1.c1')).toBeNull()
    expect(storage.getItem('rytta.book.notes')).toBe('on')
    expect(deleteDatabase).toHaveBeenCalledWith('rytta-live-notes')
  })
})

describe('what a reader closed of what they were shown', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('goes on signing out, without a question about unsent work', () => {
    const storage = memoryStorage({ 'rytta.show.marks.u1': '{}' })
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('indexedDB', { deleteDatabase: vi.fn() })
    expect(unsentDeviceData()).toBe(false)
    forgetDeviceData()
    expect(storage.getItem('rytta.show.marks.u1')).toBeNull()
  })
})

describe('a storage that refuses', () => {
  afterEach(() => vi.unstubAllGlobals())
  const refusing = () =>
    vi.stubGlobal('localStorage', {
      ...memoryStorage({}),
      length: 0,
      setItem: () => {
        throw new Error('full')
      },
    })
  it('says so, and the text lasts while the app is open, until it is cleared', () => {
    refusing()
    expect(writeDevice('rytta.book.summary.u1.c1.e3', 'uno')).toBe(false)
    expect(readDevice('rytta.book.summary.u1.c1.e3')).toBe('uno')
    clearDevice('rytta.book.summary.u1.c1.e3')
    expect(readDevice('rytta.book.summary.u1.c1.e3')).toBeNull()
  })
  it('signing out still asks, and takes it away', () => {
    refusing()
    writeDevice('rytta.session.close.u1.c1', 'dos')
    expect(unsentDeviceData()).toBe(true)
    forgetDeviceData()
    expect(unsentDeviceData()).toBe(false)
    expect(readDevice('rytta.session.close.u1.c1')).toBeNull()
  })
})
