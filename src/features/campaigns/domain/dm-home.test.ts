import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createHeldCommits,
  dmHomeSchema,
  heldCommitMs,
  heldReducer,
  nextDue,
  waitingRows,
  type DmHome,
  type HeldDecision,
  type HeldState,
  type WaitingInput,
} from './dm-home'

const order = (id: string, over: Partial<DmHome['orders'][number]> = {}) => ({
  id,
  created_at: '2026-12-21T20:00:00Z',
  kind: 'purchase' as const,
  shop_id: '00000000-0000-4000-8000-0000000000d1',
  character_id: '00000000-0000-4000-8000-0000000000c1',
  character_name: 'Tomás',
  shop_name: 'La Lonja',
  total: 100,
  line_count: 1,
  first_item: 'Poción de curación',
  offered: false,
  ...over,
})
const ids = {
  a: '00000000-0000-4000-8000-00000000000a',
  b: '00000000-0000-4000-8000-00000000000b',
  c: '00000000-0000-4000-8000-00000000000c',
}
const home = (over: Partial<DmHome> = {}): DmHome => ({
  orders: [],
  orders_pending: 0,
  proposals_pending: 0,
  invitations_pending: 0,
  unlinked_players: 0,
  prep: {
    recorded: false,
    hidden: false,
    players: 2,
    storeroom_live: 0,
    encounters: 2,
    session_started: true,
  },
  ...over,
})

describe('RYT-255 get_dm_home', () => {
  it('parses the answer, offers and an order with no lines', () => {
    const parsed = dmHomeSchema.parse(
      home({
        orders: [
          order(ids.a),
          order(ids.b, { offered: true }),
          order(ids.c, { line_count: 0, first_item: null }),
        ],
        orders_pending: 3,
      }),
    )
    expect(parsed.orders.map((o) => o.offered)).toEqual([false, true, false])
    expect(parsed.orders[2]).toMatchObject({ line_count: 0, first_item: null })
  })

  it('refuses a malformed answer rather than showing a wrong count', () => {
    expect(() => dmHomeSchema.parse({ ...home(), proposals_pending: -1 })).toThrow()
    expect(() => dmHomeSchema.parse({ ...home(), prep: undefined })).toThrow()
  })
})

describe('RYT-255 Te esperan', () => {
  const input = (over: Partial<WaitingInput> = {}): WaitingInput => ({
    joins: [],
    rest: null,
    home: home(),
    treasury: 0,
    belowPartyLevel: 0,
    ...over,
  })

  it('draws nothing when nothing waits', () => {
    expect(waitingRows(input())).toEqual([])
  })

  it('sorts by kind, then by age, and says which settle in place', () => {
    const rows = waitingRows(
      input({
        joins: [
          { id: 'j2', name: 'Lucía', at: '2026-12-21T20:12:00Z' },
          { id: 'j1', name: 'Oriol', at: '2026-12-21T20:10:00Z' },
        ],
        rest: {
          id: 'r1',
          kind: 'short',
          requester: 'Bruna',
          yes: 2,
          voters: 4,
          at: '2026-12-21T20:05:00Z',
        },
        home: home({
          orders: [order(ids.b, { offered: true }), order(ids.a)],
          orders_pending: 7,
          proposals_pending: 3,
          invitations_pending: 1,
          unlinked_players: 1,
        }),
        treasury: 2,
        belowPartyLevel: 1,
      }),
    )
    expect(rows.map((row) => [row.key, row.settle])).toEqual([
      ['join:j1', 'place'],
      ['join:j2', 'place'],
      ['rest:r1', 'place'],
      [`order:${ids.a}`, 'place'],
      [`order:${ids.b}`, 'link'],
      ['more-orders', 'link'],
      ['proposals', 'link'],
      ['invitations', 'link'],
      ['treasury', 'link'],
      ['below', 'link'],
      ['unlinked', 'link'],
    ])
    expect(rows[2]).toMatchObject({ kind: 'rest', restKind: 'short', yes: 2, voters: 4 })
    expect(rows[5]).toMatchObject({ count: 5 })
  })

  it('R7: only an order at the listed price settles in place', () => {
    const rows = waitingRows(input({ home: home({ orders: [order(ids.a, { offered: true })] }) }))
    expect(rows).toEqual([expect.objectContaining({ kind: 'offer', settle: 'link' })])
  })

  it('leaves out the counts it cannot trust', () => {
    const rows = waitingRows(
      input({
        home: null,
        treasury: null,
        belowPartyLevel: 2,
        joins: [{ id: 'j', name: 'O', at: '' }],
      }),
    )
    expect(rows.map((row) => row.kind)).toEqual(['join', 'below'])
  })
})

const accept: HeldDecision = { kind: 'join', accept: true }
const reduce = (state: HeldState, ...actions: Parameters<typeof heldReducer>[1][]) =>
  actions.reduce(heldReducer, state)

describe('RYT-255 R2 held commit, the reducer', () => {
  it('holds a settled row for five seconds, then sends it', () => {
    const held = reduce({}, { type: 'settle', key: 'join:j1', decision: accept, now: 1000 })
    expect(held['join:j1']).toEqual({ phase: 'held', decision: accept, until: 1000 + heldCommitMs })
    expect(nextDue(held)).toBe(6000)
    expect(reduce(held, { type: 'due', now: 5999 })).toBe(held)
    expect(reduce(held, { type: 'due', now: 6000 })['join:j1']?.phase).toBe('sending')
  })

  it('Deshacer inside the window cancels; once sending it does not', () => {
    const held = reduce({}, { type: 'settle', key: 'k', decision: accept, now: 0 })
    expect(reduce(held, { type: 'undo', key: 'k' })).toEqual({})
    const sending = reduce(held, { type: 'flush' })
    expect(reduce(sending, { type: 'undo', key: 'k' })).toBe(sending)
  })

  it('ignores a double tap', () => {
    const held = reduce({}, { type: 'settle', key: 'k', decision: accept, now: 0 })
    expect(
      reduce(held, {
        type: 'settle',
        key: 'k',
        decision: { kind: 'join', accept: false },
        now: 10,
      }),
    ).toBe(held)
  })

  it('records the answer, retries a failure, and never retries one settled elsewhere', () => {
    const sending = reduce(
      {},
      { type: 'settle', key: 'k', decision: accept, now: 0 },
      { type: 'flush' },
    )
    expect(reduce(sending, { type: 'sent', key: 'k' })['k']?.phase).toBe('done')
    const failed = reduce(sending, { type: 'failed', key: 'k', reason: 'offline' })
    expect(failed['k']).toMatchObject({ phase: 'failed', reason: 'offline' })
    expect(reduce(failed, { type: 'retry', key: 'k' })['k']?.phase).toBe('sending')
    const gone = reduce(sending, { type: 'failed', key: 'k', reason: 'gone' })
    expect(reduce(gone, { type: 'retry', key: 'k' })).toBe(gone)
  })

  it('forgets a done row once the server no longer lists it', () => {
    const done = reduce(
      {},
      { type: 'settle', key: 'k', decision: accept, now: 0 },
      { type: 'flush' },
      { type: 'sent', key: 'k' },
    )
    expect(reduce(done, { type: 'prune', present: ['k'] })).toBe(done)
    expect(reduce(done, { type: 'prune', present: [] })).toEqual({})
  })
})

describe('RYT-255 R2 held commit, on a clock', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  type Send = (key: string, decision: HeldDecision) => Promise<void>
  const driver = (send = vi.fn<Send>(() => Promise.resolve())) => {
    const changes: HeldState[] = []
    const held = createHeldCommits({
      send,
      reason: (error) =>
        error instanceof Error && error.message === 'gone' ? 'gone' : 'unavailable',
      onChange: (state) => changes.push(state),
      now: () => Date.now(),
    })
    return { held, send, changes }
  }

  it('sends nothing for five seconds, then sends once', async () => {
    const { held, send } = driver()
    held.settle('join:j1', accept)
    await vi.advanceTimersByTimeAsync(heldCommitMs - 1)
    expect(send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('join:j1', accept)
    expect(held.state()['join:j1']?.phase).toBe('done')
  })

  it('Deshacer sends nothing at all', async () => {
    const { held, send } = driver()
    held.settle('join:j1', accept)
    await vi.advanceTimersByTimeAsync(3000)
    held.undo('join:j1')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(send).not.toHaveBeenCalled()
    expect(held.state()).toEqual({})
  })

  it('leaving the page sends what is held at once, and only once', async () => {
    const { held, send } = driver()
    held.settle('a', accept)
    held.settle('b', { kind: 'order', approve: true })
    held.flush()
    expect(send).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('a failure stays on the row; settled elsewhere is said as such', async () => {
    const { held } = driver(vi.fn<Send>(() => Promise.reject(new Error('gone'))))
    held.settle('k', accept)
    await vi.advanceTimersByTimeAsync(heldCommitMs)
    expect(held.state()['k']).toMatchObject({ phase: 'failed', reason: 'gone' })
  })

  it('times each row from its own tap', async () => {
    const { held, send } = driver()
    held.settle('a', accept)
    await vi.advanceTimersByTimeAsync(2000)
    held.settle('b', accept)
    await vi.advanceTimersByTimeAsync(3000)
    expect(send.mock.calls.map(([key]) => key)).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(2000)
    expect(send.mock.calls.map(([key]) => key)).toEqual(['a', 'b'])
    held.dispose()
  })
})
