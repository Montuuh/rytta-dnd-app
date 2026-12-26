import { afterEach, describe, expect, it, vi } from 'vitest'
import { liveChannelUp } from '@/shared/lib/live-poll'
import { newShow } from '../domain/content'
import { campaignId, ilse, liveRow, myRow, showId, shownRow, table } from '../domain/shows.fixture'
import { createShowingRepository, showChannelKey } from './repository'

vi.mock('@/shared/api/supabase', () => ({ activeSchema: () => 'pre' }))

const now = '2026-12-23T20:41:00+00:00'
const requestId = '5c1d9a3e-2b7f-4c1a-9e3d-7a6b5c4d3e2f'

function setup(data: unknown, error: { message: string; code?: string } | null = null) {
  const abortSignal = vi.fn()
  const rpc = vi.fn((_name: string, _args?: unknown) => {
    const answer = Promise.resolve({ data, error })
    return Object.assign(answer, {
      abortSignal: (signal: AbortSignal) => {
        abortSignal(signal)
        return answer
      },
    })
  })
  return { rpc, abortSignal, repo: createShowingRepository({ rpc } as never) }
}

describe('the functions of the database', () => {
  it('reads what is shown to me, and can be left waiting', async () => {
    const { rpc, abortSignal, repo } = setup({ now, shows: [myRow()] })
    const { signal } = new AbortController()
    expect(await repo.mine(signal)).toMatchObject([{ id: showId, campaign: 'La Puerta de Sal' }])
    expect(rpc).toHaveBeenCalledWith('get_my_shows')
    expect(abortSignal).toHaveBeenCalledWith(signal)
  })
  it('shows to some, and answers what is live now', async () => {
    const { rpc, repo } = setup({ now, live: [liveRow()], players: table })
    const what = newShow({ kind: 'note', body: 'Corred.' }, '', null)
    const input = { what, people: [ilse], keep: true, requestId }
    expect((await repo.show(campaignId, input)).live).toHaveLength(1)
    expect(rpc).toHaveBeenCalledWith('show_to_table', {
      target_campaign: campaignId,
      what,
      people: [ilse],
      keep: true,
      request_id: requestId,
    })
  })
  it('tells a refusal from an answer that never came', async () => {
    const input = {
      what: newShow({ kind: 'note', body: 'Corred.' }, '', null),
      people: null,
      keep: true,
      requestId,
    }
    const reasonOf = (error: { message: string; code?: string } | null, data: unknown = null) =>
      setup(data, error)
        .repo.show(campaignId, input)
        .catch(({ reason }: { reason: string }) => reason)
    expect(await reasonOf({ message: 'People changed', code: 'P0001' })).toBe('people')
    expect(await reasonOf({ message: 'Invalid request', code: '22023' })).toBe('unavailable')
    // A gateway, no network, a lost connection of the database, and an answer that does not read.
    expect(await reasonOf({ message: 'Service unavailable' })).toBe('lost')
    expect(await reasonOf({ message: 'TypeError: Failed to fetch', code: '' })).toBe('lost')
    expect(await reasonOf({ message: 'server closed', code: '08006' })).toBe('lost')
    expect(await reasonOf(null, { odd: true })).toBe('lost')
  })
  it('stops, removes and marks one', async () => {
    const { rpc, abortSignal, repo } = setup(null)
    await repo.stop(campaignId, showId)
    await repo.remove(campaignId, showId)
    await repo.mark(showId, true)
    expect(rpc.mock.calls).toEqual([
      ['stop_showing', { target_campaign: campaignId, target_show: showId }],
      ['remove_shown', { target_campaign: campaignId, target_show: showId }],
      ['mark_show', { target_show: showId, closed: true }],
    ])
    // None of them waits for ever: each one is let go of.
    expect(abortSignal).toHaveBeenCalledTimes(3)
  })
  it('reads the table screen and a page of what is kept', async () => {
    expect(await setup(null).repo.table(campaignId)).toBeNull()
    const { rpc, repo } = setup({ items: [shownRow()], next_before: now })
    expect(await repo.shown(campaignId, null)).toMatchObject({ next_before: now })
    expect(rpc).toHaveBeenCalledWith('list_shown', {
      target_campaign: campaignId,
      before_at: null,
      max_rows: 60,
    })
  })
  it('says why it was refused, and never sends what is not an id', async () => {
    const refused = setup(null, { message: 'People changed' })
    await expect(refused.repo.dm(campaignId)).rejects.toMatchObject({ reason: 'people' })
    const { rpc, repo } = setup(null)
    await expect(repo.stop(campaignId, 'x')).rejects.toThrow()
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('the signals', () => {
  afterEach(() => vi.clearAllMocks())
  it('follow one person’s rows, new and raised, and leave no channel behind', async () => {
    let change: (event: { new: unknown }) => void = () => {}
    let status: (next: string) => void = () => {}
    const channel = {
      on: vi.fn((_kind: string, _filter: unknown, listener: typeof change) => {
        change = listener
        return channel
      }),
      subscribe: vi.fn((listener: typeof status) => {
        status = listener
        return channel
      }),
    }
    const removeChannel = vi.fn()
    const onSignal = vi.fn()
    const repo = createShowingRepository({ channel: () => channel, removeChannel } as never)
    const stop = repo.subscribe(ilse, onSignal)
    await vi.waitFor(() => expect(channel.subscribe).toHaveBeenCalled())
    expect(channel.on.mock.calls[0]![1]).toEqual({
      event: '*',
      schema: 'pre',
      table: 'show_signals',
      filter: `user_id=eq.${ilse}`,
    })
    status('SUBSCRIBED')
    expect(liveChannelUp(showChannelKey(ilse))).toBe(true)
    change({ new: { campaign_id: campaignId } })
    change({ new: {} })
    expect(onSignal.mock.calls).toEqual([[null], [campaignId], [null]])
    stop()
    expect(removeChannel).toHaveBeenCalledTimes(1)
    expect(liveChannelUp(showChannelKey(ilse))).toBe(false)
  })
})
