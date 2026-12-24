import { QueryObserver, onlineManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LiveQueryClient } from './live-query-client'

const queryKey = ['private', 'dm', 'campaign', 'c', 'stash']
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

/** What the server holds, and readings that answer when told, with what there was when they left. */
function server() {
  let now = 'before'
  const readings: { answer: () => void; fail: () => void }[] = []
  return {
    readings,
    change: (next: string) => void (now = next),
    read: () =>
      new Promise<string>((resolve, reject) => {
        const seen = now
        readings.push({ answer: () => resolve(seen), fail: () => reject(new Error('lost')) })
      }),
  }
}

describe('a change said while a screen is read for the first time', () => {
  let cache = new LiveQueryClient()
  let stop = () => {}
  /** A screen that reads it, as `useQuery` does. */
  const show = (read: () => Promise<string>, options: { retry?: number } = {}) => {
    const observer = new QueryObserver(cache, {
      queryKey,
      queryFn: read,
      staleTime: 30_000,
      retry: options.retry ?? false,
      retryDelay: 0,
    })
    stop = observer.subscribe(() => {})
    return observer
  }
  const signal = () => cache.invalidateQueries({ queryKey: queryKey.slice(0, 4) })
  beforeEach(() => {
    cache = new LiveQueryClient()
  })
  afterEach(() => {
    stop()
    cache.clear()
    onlineManager.setOnline(true)
  })

  it('ends in the new state: the reading that left before it is followed by another', async () => {
    const { readings, change, read } = server()
    const screen = show(read)
    change('after')
    void signal()
    expect(readings).toHaveLength(1)
    readings[0]!.answer()
    await settled()
    // What there is meanwhile is shown.
    expect(screen.getCurrentResult().data).toBe('before')
    expect(readings).toHaveLength(2)
    readings[1]!.answer()
    await settled()
    expect(screen.getCurrentResult().data).toBe('after')
    expect(readings).toHaveLength(2)
  })
  it('asks for one more however many signals there were, and for none after them', async () => {
    const { readings, read } = server()
    show(read)
    for (let n = 0; n < 5; n += 1) void signal()
    readings[0]!.answer()
    await settled()
    readings[1]!.answer()
    await settled()
    expect(readings).toHaveLength(2)
  })
  it('asks for none when the reading left after it', async () => {
    const { readings, read } = server()
    cache.getQueryCache().build(cache, { queryKey, queryFn: read })
    await signal()
    show(read)
    readings[0]!.answer()
    await settled()
    expect(readings).toHaveLength(1)
  })
  it('with something on screen it leaves the reading in flight for one of now, as always', async () => {
    const { readings, change, read } = server()
    const screen = show(read)
    readings[0]!.answer()
    await settled()
    void cache.refetchQueries({ queryKey })
    change('after')
    void signal()
    expect(readings).toHaveLength(3)
    readings[2]!.answer()
    readings[1]!.answer()
    await settled()
    expect(screen.getCurrentResult().data).toBe('after')
    expect(readings).toHaveLength(3)
  })
  it('a reading that failed is tried again after it, and that one is of now', async () => {
    const { readings, change, read } = server()
    const screen = show(read, { retry: 1 })
    change('after')
    void signal()
    readings[0]!.fail()
    await settled()
    await settled()
    readings[1]!.answer()
    await settled()
    expect(screen.getCurrentResult().data).toBe('after')
    expect(readings).toHaveLength(2)
  })
  it('a reading that waits for the connection has not left: it is enough', async () => {
    const { readings, change, read } = server()
    onlineManager.setOnline(false)
    const screen = show(read)
    expect(screen.getCurrentResult().fetchStatus).toBe('paused')
    void signal()
    change('after')
    onlineManager.setOnline(true)
    cache.getQueryCache().onOnline()
    await settled()
    readings[0]!.answer()
    await settled()
    expect(screen.getCurrentResult().data).toBe('after')
    expect(readings).toHaveLength(1)
  })
  it('a refusal may be from before the change too: it is asked once more', async () => {
    const { readings, change, read } = server()
    const screen = show(read)
    change('after')
    void signal()
    readings[0]!.fail()
    await settled()
    expect(readings).toHaveLength(2)
    readings[1]!.answer()
    await settled()
    expect(screen.getCurrentResult().data).toBe('after')
    expect(readings).toHaveLength(2)
  })
  it('one that only says it is old does not silence the signal that comes after', async () => {
    const { readings, change, read } = server()
    const screen = show(read)
    void cache.invalidateQueries({ queryKey, refetchType: 'none' })
    change('after')
    void signal()
    readings[0]!.answer()
    await settled()
    readings[1]!.answer()
    await settled()
    expect(screen.getCurrentResult().data).toBe('after')
    expect(readings).toHaveLength(2)
  })
  it('one that only says it is old reads nothing, and is not waited for', async () => {
    const { readings, read } = server()
    show(read)
    await cache.invalidateQueries({ queryKey, refetchType: 'none' })
    readings[0]!.answer()
    await settled()
    expect(readings).toHaveLength(1)
    expect(cache.getQueryState(queryKey)?.isInvalidated).toBe(true)
  })
  it('written by hand between two signals, one reading more is enough', async () => {
    const { readings, change, read } = server()
    const screen = show(read)
    void signal()
    cache.setQueryData(queryKey, 'by hand')
    change('after')
    void signal()
    expect(readings).toHaveLength(2)
    readings[0]!.answer()
    readings[1]!.answer()
    await settled()
    expect(screen.getCurrentResult().data).toBe('after')
    expect(readings).toHaveLength(2)
  })
  it('whoever waits for the answer waits for the one of now', async () => {
    const { readings, change, read } = server()
    show(read)
    change('after')
    let done = false
    void signal().then(() => (done = true))
    readings[0]!.answer()
    await settled()
    expect(done).toBe(false)
    readings[1]!.answer()
    await settled()
    expect(done).toBe(true)
    expect(cache.getQueryData(queryKey)).toBe('after')
  })
  it('a screen that was left reads nothing, and the next to open reads again', async () => {
    const { readings, read } = server()
    show(read)
    void signal()
    stop()
    readings[0]!.answer()
    await settled()
    expect(readings).toHaveLength(1)
    show(read)
    expect(readings).toHaveLength(2)
  })
  it('a screen forgotten or cancelled meanwhile is not read again', async () => {
    const { readings, read } = server()
    show(read)
    void signal()
    await cache.cancelQueries({ queryKey })
    readings[0]!.answer()
    await settled()
    void cache.refetchQueries({ queryKey })
    void signal()
    cache.removeQueries({ queryKey })
    readings.at(-1)!.answer()
    await settled()
    expect(readings.length).toBeLessThanOrEqual(2)
  })
})
