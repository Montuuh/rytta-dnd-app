import { onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { firstRead } from './first-read'

/** A query as a screen sees it, with every state it goes through. */
function watched(read: () => Promise<unknown>) {
  // oxlint-disable-next-line no-restricted-syntax -- a plain client: nothing here is a screen's
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const observer = new QueryObserver(client, { queryKey: ['one'], queryFn: read })
  const seen: boolean[] = []
  observer.subscribe((result) => seen.push(firstRead(result)))
  return { observer, seen }
}
const failing = () => Promise.reject(new Error('unavailable'))

describe('the first reading of a query', () => {
  afterEach(() => onlineManager.setOnline(true))

  it('lasts until the first answer', async () => {
    const { observer, seen } = watched(() => Promise.resolve(1))
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toBe(1))
    expect(seen).toEqual([true, false])
  })

  it('does not start again when what failed is asked for again', async () => {
    const { observer, seen } = watched(failing)
    await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true))
    seen.length = 0
    await observer.refetch()
    expect(seen.length).toBeGreaterThan(0)
    expect(seen).not.toContain(true)
  })

  it('is over while there is no connection to read with', () => {
    onlineManager.setOnline(false)
    const { observer } = watched(() => Promise.resolve(1))
    expect(observer.getCurrentResult().fetchStatus).toBe('paused')
    expect(firstRead(observer.getCurrentResult())).toBe(false)
  })
})
