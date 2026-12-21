import { beforeEach, describe, expect, it, vi } from 'vitest'
import { unsentDeviceData } from '@/shared/lib/device-data'
import { clearSearches, forgetSearches, readSearches, rememberSearch } from './recents'

const memory = new Map<string, string>()
const storage = {
  get length() {
    return memory.size
  },
  key: (at: number) => [...memory.keys()][at] ?? null,
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, value),
  removeItem: (key: string) => void memory.delete(key),
}
const [ilse, tomas] = ['user-ilse', 'user-tomas']
const [harbour, tower] = ['campaign-harbour', 'campaign-tower']

describe('RYT-257 the last searches of a device', () => {
  beforeEach(() => {
    memory.clear()
    vi.stubGlobal('localStorage', storage)
  })

  it('keeps the words typed, newest first, once each and at most eight', () => {
    for (const query of ['cobertura', 'Agarrado', '  descanso   corto ', 'COBERTURA', ' ', '?'])
      rememberSearch(ilse, harbour, query)
    expect(readSearches(ilse, harbour)).toEqual(['COBERTURA', 'descanso corto', 'Agarrado'])
    for (let at = 0; at < 12; at += 1) rememberSearch(ilse, harbour, `regla ${at}`)
    expect(readSearches(ilse, harbour)).toHaveLength(8)
    expect(rememberSearch(ilse, harbour, 'x'.repeat(200))[0]).toHaveLength(80)
  })

  it('separates accounts and campaigns, and "Borrar" clears only this one', () => {
    rememberSearch(ilse, harbour, 'cuerda')
    rememberSearch(ilse, tower, 'dragón')
    rememberSearch(tomas, harbour, 'escudo')
    clearSearches(ilse, harbour)
    expect(readSearches(ilse, harbour)).toEqual([])
    expect(readSearches(ilse, tower)).toEqual(['dragón'])
    expect(readSearches(tomas, harbour)).toEqual(['escudo'])
  })

  it('forgets the other accounts when one signs in, and everyone on sign-out', () => {
    memory.set('rytta-theme', 'dark')
    rememberSearch(ilse, harbour, 'cuerda')
    rememberSearch(tomas, harbour, 'escudo')
    forgetSearches(tomas)
    expect([readSearches(ilse, harbour), readSearches(tomas, harbour)]).toEqual([[], ['escudo']])
    forgetSearches()
    expect([...memory.keys()]).toEqual(['rytta-theme'])
  })

  it('does not count as unsent work', () => {
    rememberSearch(ilse, harbour, 'cuerda')
    expect(unsentDeviceData()).toBe(false)
  })

  it('works with storage blocked or holding something unreadable', () => {
    memory.set(`rytta-search:${ilse}:${harbour}`, '{"not":"a list"}')
    expect(readSearches(ilse, harbour)).toEqual([])
    memory.set(`rytta-search:${ilse}:${harbour}`, 'not json')
    expect(readSearches(ilse, harbour)).toEqual([])
    vi.stubGlobal('localStorage', undefined)
    expect(rememberSearch(ilse, harbour, 'cuerda')).toEqual(['cuerda'])
    expect(readSearches(ilse, harbour)).toEqual([])
    expect(() => clearSearches(ilse, harbour)).not.toThrow()
    expect(() => forgetSearches()).not.toThrow()
  })
})
