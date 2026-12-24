import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followPaper, ownSheetKey, paperAt, paperAtRisk } from './papers'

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
  server.loadOwnSheet.mockReset()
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

describe('two tabs of the same person', () => {
  /** Each tab has the modules, and so the memory, of its own; the device is one. */
  const openTab = async () => {
    vi.resetModules()
    const tab = await import('./papers')
    const memory = new QueryClient()
    tab.followPaper(place, 'u1', memory)
    return { ...tab, memory, paper: tab.paperAt(place, memory) }
  }
  const sheet = { note: 'Odo', revision: 1 }
  const stored = () => JSON.parse(device.get(key)!) as { text: string; sent: string[] }
  const cut = async () => {
    const { CheatError } = await import('./repository')
    server.saveNote.mockRejectedValue(new CheatError('lost'))
  }

  it('keep the words of the one that was closed without signal', async () => {
    await cut()
    const [a, b] = [await openTab(), await openTab()]
    a.paper.seen(sheet)
    b.paper.seen(sheet)
    b.paper.write('Odo\nBruna')
    await vi.advanceTimersByTimeAsync(800)
    b.paper.drop()
    a.paper.write('Odo\nSael')
    expect(stored().text).toBe('Odo\nBruna\nSael')
    expect(a.paper.get().text).toBe('Odo\nBruna\nSael')
    // What the closed one sent, and nobody answered for, is known as its own if it did arrive.
    expect(stored().sent).toContain('Odo\nBruna')
    server.saveNote.mockReset().mockResolvedValueOnce('stale').mockResolvedValue({ revision: 3 })
    server.loadOwnSheet.mockResolvedValue({ note: 'Odo\nBruna', revision: 2, pins: [] })
    await a.paper.push()
    expect(server.saveNote).toHaveBeenLastCalledWith('c1', 'Odo\nBruna\nSael', 2)
    expect(device.size).toBe(0)
    a.paper.drop()
  })
  it('go from one to the other without writing a line twice', async () => {
    await cut()
    const [a, b] = [await openTab(), await openTab()]
    a.paper.seen(sheet)
    b.paper.seen(sheet)
    b.paper.write('Odo\nBru')
    a.paper.write('Odo\nSael')
    b.paper.write('Odo\nBruna')
    expect(stored().text).toBe('Odo\nBruna\nSael')
    a.paper.write('Odo\nBru\nSael sabe')
    expect(stored().text).toBe('Odo\nBruna\nSael sabe')
    a.paper.drop()
    b.paper.drop()
  })
  it('meet when one had read a newer paper than the other', async () => {
    await cut()
    const [a, b] = [await openTab(), await openTab()]
    b.paper.seen(sheet)
    b.paper.write('Odo\nBruna')
    a.paper.seen({ note: 'Odo\nIlse', revision: 2 })
    a.paper.write('Odo\nIlse\nSael')
    expect(stored()).toMatchObject({ note: 'Odo\nIlse', revision: 2 })
    for (const line of ['Odo', 'Ilse', 'Bruna', 'Sael'])
      expect(
        stored()
          .text.split('\n')
          .filter((one) => one === line),
      ).toHaveLength(1)
    a.paper.drop()
    b.paper.drop()
  })
  it('send what the closed one left when the signal is back, with nothing written here', async () => {
    await cut()
    const [a, b] = [await openTab(), await openTab()]
    a.paper.seen(sheet)
    b.paper.seen(sheet)
    b.paper.write('Odo\nBruna')
    b.paper.drop()
    server.saveNote.mockReset().mockResolvedValue({ revision: 2 })
    a.pushPapers()
    await settled()
    expect(server.saveNote.mock.calls).toEqual([['c1', 'Odo\nBruna', 1]])
    expect(a.paper.get().text).toBe('Odo\nBruna')
    expect(device.size).toBe(0)
  })
})

describe('two tabs whose words do not fit together', () => {
  it('leaves all of them on the device', async () => {
    vi.resetModules()
    const tab = await import('./papers')
    const paper = tab.paperAt(place, new QueryClient())
    paper.seen({ note: '', revision: 1 })
    const other = { text: 'b'.repeat(3000), note: '', revision: 1, sent: [] }
    device.set(key, JSON.stringify(other))
    paper.write('a'.repeat(3000))
    await vi.advanceTimersByTimeAsync(800)
    expect(server.saveNote).not.toHaveBeenCalled()
    const { text } = JSON.parse(device.get(key)!) as { text: string }
    expect(text).toBe(`${'b'.repeat(3000)}\n${'a'.repeat(3000)}`)
    paper.drop()
  })
})

describe('a paper that was left', () => {
  const deferred = () => {
    let answer: (value: unknown) => void = () => {}
    server.saveNote.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    return (value: unknown) => answer(value)
  }
  const writeOne = () => {
    followPaper(place, 'u1', cache)
    const paper = paperAt(place, cache)
    paper.seen({ note: '', revision: 1 })
    paper.write('Odo')
    return paper
  }

  it('sends the words that came after the save on its way', async () => {
    const answer = deferred()
    const paper = writeOne()
    void paper.push()
    paper.write('Odo miente')
    followPaper(other, 'u1', cache)
    server.saveNote.mockResolvedValue({ revision: 3 })
    answer({ revision: 2 })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(server.saveNote.mock.calls).toEqual([
      ['c1', 'Odo', 1],
      ['c1', 'Odo miente', 2],
    ])
    expect(device.size).toBe(0)
  })
  it('is the same one when the DM comes back before it is saved', async () => {
    const answer = deferred()
    const paper = writeOne()
    followPaper(other, 'u1', cache)
    followPaper(place, 'u1', cache)
    expect(paperAt(place, cache)).toBe(paper)
    paper.write('Odo miente')
    answer({ revision: 2 })
    await vi.advanceTimersByTimeAsync(800)
    expect(server.saveNote).toHaveBeenLastCalledWith('c1', 'Odo miente', 2)
    // Settled while the DM is on it, it is still the one of this campaign.
    expect(paperAt(place, cache)).toBe(paper)
  })
  it('counts as a risk until it is saved, where the device keeps nothing', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      removeItem: () => {},
      setItem: () => {
        throw new Error('full')
      },
    })
    const { CheatError } = await import('./repository')
    server.saveNote.mockRejectedValueOnce(new CheatError('lost'))
    writeOne()
    expect(paperAtRisk()).toBe(true)
    followPaper(other, 'u1', cache)
    await settled()
    expect(paperAtRisk()).toBe(true)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(server.saveNote).toHaveBeenCalledTimes(2)
    expect(paperAtRisk()).toBe(false)
  })
  it('lets go of what the server refuses and the device keeps', async () => {
    const { CheatError } = await import('./repository')
    server.saveNote.mockRejectedValue(new CheatError('forbidden'))
    const paper = writeOne()
    followPaper(other, 'u1', cache)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(server.saveNote).toHaveBeenCalledTimes(1)
    expect([...device.keys()]).toEqual([key])
    expect(paperAt(place, cache)).not.toBe(paper)
  })
  it('does nothing more under another account', async () => {
    const answer = deferred()
    writeOne()
    followPaper(other, 'u1', cache)
    // Signed out, and another person in the same page.
    device.clear()
    followPaper(null, null, cache)
    followPaper({ userId: 'u2', campaignId: 'c1' }, 'u2', cache)
    answer('stale')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(server.loadOwnSheet).not.toHaveBeenCalled()
    expect(server.saveNote).toHaveBeenCalledTimes(1)
    expect(device.size).toBe(0)
  })
})
