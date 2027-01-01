import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rounds } from './rounds'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
const times = { gatherMs: 150, gapMs: 1_000, limitMs: 15_000 }
/** A round that takes as long as it is told. */
const taking = (ms: number) => vi.fn(() => new Promise((done) => setTimeout(done, ms)))

describe('rounds', () => {
  it('gathers the signals of one operation', async () => {
    const run = taking(50)
    const { ask } = rounds(run, times)
    ask()
    ask()
    await vi.advanceTimersByTimeAsync(149)
    expect(run).not.toHaveBeenCalled()
    ask()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(run).toHaveBeenCalledTimes(1)
  })
  it('asks once more for what comes during a round, and keeps its distance', async () => {
    const run = taking(300)
    const { ask } = rounds(run, times)
    ask()
    await vi.advanceTimersByTimeAsync(200)
    expect(run).toHaveBeenCalledTimes(1)
    ask()
    ask()
    await vi.advanceTimersByTimeAsync(1_200)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(run).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(run).toHaveBeenCalledTimes(2)
    ask()
    await vi.advanceTimersByTimeAsync(200)
    expect(run).toHaveBeenCalledTimes(3)
  })
  it('a signal just after a round waits for its turn', async () => {
    const run = taking(50)
    const { ask } = rounds(run, times)
    ask()
    await vi.advanceTimersByTimeAsync(300)
    ask()
    await vi.advanceTimersByTimeAsync(700)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(300)
    expect(run).toHaveBeenCalledTimes(2)
  })
  it('signals that never stop do not starve it, nor make it ask without rest', async () => {
    let ended = 0
    const run = vi.fn(async () => {
      await new Promise((done) => setTimeout(done, 250))
      ended++
    })
    const { ask } = rounds(run, times)
    for (let at = 0; at < 6_000; at += 200) {
      ask()
      await vi.advanceTimersByTimeAsync(200)
    }
    expect(ended).toBeGreaterThanOrEqual(4)
    expect(run.mock.calls.length).toBeLessThanOrEqual(6)
  })
  it('leaves behind a round that never ends', async () => {
    const run = vi.fn(() => new Promise(() => {}))
    const { ask } = rounds(run, times)
    ask()
    await vi.advanceTimersByTimeAsync(1_000)
    ask()
    await vi.advanceTimersByTimeAsync(14_000)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(run).toHaveBeenCalledTimes(2)
  })
  it('goes on after a round that fails, and ends when it is stopped', async () => {
    const run = vi.fn(() => Promise.reject(new Error('down')))
    const { ask, stop } = rounds(run, times)
    ask()
    await vi.advanceTimersByTimeAsync(1_200)
    ask()
    await vi.advanceTimersByTimeAsync(200)
    expect(run).toHaveBeenCalledTimes(2)
    stop()
    ask()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(run).toHaveBeenCalledTimes(2)
  })
})
