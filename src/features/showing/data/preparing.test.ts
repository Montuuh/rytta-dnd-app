import { describe, expect, it, vi } from 'vitest'
import { file } from '../domain/shows.fixture'
import { createPreparing, PrepareError } from './preparing'

/** Tries that end when the test says so. */
function byHand() {
  const tries: {
    resolve: () => void
    reject: (error: unknown) => void
    progress: (share: number) => void
    signal: AbortSignal
  }[] = []
  const run = vi.fn(
    (progress: (share: number) => void, signal: AbortSignal) =>
      new Promise<typeof file>((resolve, reject) =>
        tries.push({ resolve: () => resolve(file), reject, progress, signal }),
      ),
  )
  return { tries, job: createPreparing(run), run }
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('making the file ready', () => {
  it('starts once, tells its progress and hands the file to whoever was waiting', async () => {
    const { tries, job, run } = byHand()
    const seen = vi.fn()
    job.subscribe(seen)
    job.start()
    const early = job.ready()
    job.start()
    expect(run).toHaveBeenCalledTimes(1)
    tries[0]!.progress(0.5)
    expect(job.snapshot()).toEqual({ state: 'working', progress: 0.5, reason: null })
    tries[0]!.resolve()
    expect(await early).toBe(file)
    expect(job.snapshot().state).toBe('ready')
    expect(await job.ready()).toBe(file)
    expect(run).toHaveBeenCalledTimes(1)
    expect(seen).toHaveBeenCalledTimes(2)
  })
  it('a failure says why, rejects whoever waited and can be tried again', async () => {
    const { tries, job, run } = byHand()
    const early = job.ready()
    tries[0]!.reject(new PrepareError('quota'))
    await expect(early).rejects.toMatchObject({ reason: 'quota' })
    expect(job.snapshot()).toEqual({ state: 'failed', progress: null, reason: 'quota' })
    job.retry()
    expect(job.snapshot().state).toBe('working')
    job.retry()
    expect(run).toHaveBeenCalledTimes(2)
    tries[1]!.resolve()
    expect(await job.ready()).toBe(file)
  })
  it('any other error is not explained', async () => {
    const { tries, job } = byHand()
    job.start()
    tries[0]!.reject(new TypeError('x'))
    await settled()
    expect(job.snapshot().reason).toBe('unavailable')
  })
  it('dropped, it stops and says nothing more; taken up again, it starts anew', async () => {
    const { tries, job, run } = byHand()
    job.start()
    job.drop()
    expect(tries[0]!.signal.aborted).toBe(true)
    job.start()
    tries[0]!.progress(0.9)
    tries[0]!.reject(new PrepareError('unavailable'))
    await settled()
    expect(job.snapshot()).toEqual({ state: 'working', progress: null, reason: null })
    tries[1]!.resolve()
    await settled()
    job.drop()
    job.start()
    expect(job.snapshot().state).toBe('ready')
    expect(run).toHaveBeenCalledTimes(2)
  })
})
