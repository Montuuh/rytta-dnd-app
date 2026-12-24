import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followPaper, ownSheetKey, paperAt } from './papers'

const server = vi.hoisted(() => ({ saveNote: vi.fn(), loadOwnSheet: vi.fn() }))
vi.mock('./repository', async (original) => ({ ...(await original<object>()), ...server }))

const device = new Map<string, string>()
const place = { userId: 'u1', campaignId: 'c1' }
const other = { userId: 'u1', campaignId: 'c2' }
const key = 'rytta.cheat.note.u1.c1'
const settled = () => vi.advanceTimersByTimeAsync(0)
let cache = new QueryClient()

beforeEach(() => {
  vi.useFakeTimers()
  device.clear()
  cache = new QueryClient()
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => device.get(name) ?? null,
    setItem: (name: string, value: string) => void device.set(name, value),
    removeItem: (name: string) => void device.delete(name),
  })
  server.saveNote.mockReset().mockResolvedValue({ revision: 2 })
})
afterEach(() => {
  followPaper(null, null, cache)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('RYT-268 the papers of whoever has the device', () => {
  it('are one for each campaign, and what is left of one is sent on leaving it', async () => {
    followPaper(place, 'u1', cache)
    const paper = paperAt(place, cache)
    expect(paperAt({ ...place }, cache)).toBe(paper)
    paper.seen({ note: '', revision: 1 })
    paper.write('Odo')
    followPaper(other, 'u1', cache)
    await settled()
    expect(server.saveNote.mock.calls).toEqual([['c1', 'Odo', 1]])
    expect(device.size).toBe(0)
    expect(paperAt(other, cache).get().text).toBeNull()
    expect(paperAt(place, cache)).not.toBe(paper)
  })
  it('send nothing once the account is gone, and leave its words on the device', async () => {
    const paper = paperAt(place, cache)
    paper.seen({ note: '', revision: 1 })
    paper.write('Odo')
    // A session that ran out; signing out empties the device before this.
    followPaper(null, null, cache)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(server.saveNote).not.toHaveBeenCalled()
    expect(paper.get().text).toBeNull()
    expect([...device.keys()]).toEqual([key])
    // The same person is back: it goes by itself.
    followPaper(place, 'u1', cache)
    await settled()
    expect(server.saveNote.mock.calls).toEqual([['c1', 'Odo', 1]])
    expect(device.size).toBe(0)
  })
  it('do not clear what another tab has left on the device', async () => {
    const paper = paperAt(place, cache)
    paper.seen({ note: '', revision: 1 })
    paper.write('Odo')
    device.set(key, 'another tab')
    await vi.advanceTimersByTimeAsync(800)
    // Sending writes its own again: it is the last one there, and the one it may clear.
    expect(device.size).toBe(0)
    device.set(key, 'another tab')
    paper.write('Odo m')
    device.set(key, 'another tab')
    paper.write('Odo')
    expect(device.get(key)).toBe('another tab')
  })
  it('bring nothing back to the memory of a campaign that was left', async () => {
    const paper = paperAt(place, cache)
    paper.seen({ note: '', revision: 1 })
    paper.write('Odo')
    await paper.push()
    expect(cache.getQueryData(ownSheetKey(place))).toBeUndefined()
    cache.setQueryData(ownSheetKey(place), { note: 'Odo', revision: 2, pins: [] })
    paper.write('Odo miente')
    await paper.push()
    expect(cache.getQueryData(ownSheetKey(place))).toMatchObject({ note: 'Odo miente' })
  })
  it('do not trip over a damaged copy', () => {
    device.set(key, '{"text":')
    expect(paperAt(place, cache).get().text).toBeNull()
  })
})
