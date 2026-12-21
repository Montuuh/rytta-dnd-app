import { describe, expect, it, vi } from 'vitest'
import { chain, isRefused, searchReads, settle, type Read } from './source'

const read = (over: Partial<Read<string>> = {}): Read<string> => ({
  data: 'cached',
  error: null,
  isPending: false,
  isPaused: false,
  refetch: vi.fn(),
  ...over,
})

describe('RYT-257 one read, as the search sees it', () => {
  it('knows a refusal in the words of every adapter', () => {
    for (const error of [
      new Error('forbidden'),
      { code: '42501', message: 'permission denied for table quests' },
      { code: 'P0001', message: 'Forbidden' },
      Object.assign(new Error('x'), { code: 'forbidden' }),
    ])
      expect(isRefused(error)).toBe(true)
    for (const error of [null, undefined, 'forbidden', new Error('unavailable'), { code: 500 }])
      expect(isRefused(error)).toBe(false)
  })

  it('tries once more after a failure, never after a refusal', () => {
    expect(searchReads.retry(0, new Error('unavailable'))).toBe(true)
    expect(searchReads.retry(1, new Error('unavailable'))).toBe(false)
    expect(searchReads.retry(0, new Error('forbidden'))).toBe(false)
  })

  it('drops the cache of a read that is off or refused', () => {
    expect(settle(read(), false, false)).toMatchObject({ data: undefined, status: 'ready' })
    expect(settle(read({ error: new Error('forbidden') }), true, false)).toMatchObject({
      data: undefined,
      status: 'refused',
    })
    // A refusal known before the connection dropped still holds.
    expect(settle(read({ error: new Error('forbidden') }), true, true).status).toBe('refused')
  })

  it('waits, fails with Retry, and is quiet without connection', () => {
    const waiting = read({ data: undefined, isPending: true })
    expect(settle(waiting, true, false).status).toBe('loading')
    expect(settle(waiting, true, true).status).toBe('ready')
    expect(settle({ ...waiting, isPaused: true }, true, false).status).toBe('ready')
    const broken = read({ error: new Error('unavailable') })
    const settled = settle(broken, true, false)
    expect(settled).toMatchObject({ data: 'cached', status: 'error' })
    settled.retry()
    expect(broken.refetch).toHaveBeenCalledOnce()
    expect(settle(broken, true, true)).toMatchObject({ data: 'cached', status: 'ready' })
  })

  it('lets the character speak for the items and shops that hang on it', () => {
    const items = settle(read({ data: undefined }), false, false)
    const character = (over: Partial<Read<string>>) => settle(read(over), true, false)
    const failed = character({ data: undefined, error: new Error('unavailable') })
    expect(chain(failed, items)).toMatchObject({ status: 'error', retry: failed.retry })
    expect(chain(character({ data: undefined, isPending: true }), items).status).toBe('loading')
    expect(chain(character({ error: new Error('forbidden') }), items).status).toBe('refused')
    expect(chain(character({}), items)).toBe(items)
  })
})
