import { describe, expect, it, vi } from 'vitest'
import { createIndexBatch } from './index-batch'

const pack = (at: number, category: 'spells' | 'classes' | 'rules' = 'spells', version = 1) => ({
  id: `80000000-0000-4000-8000-00000000000${at}`,
  category,
  version,
})
const row = (at: number, category = 'spells', version = 1) => ({
  pack: pack(at).id,
  category,
  version,
  rows: [`${category} ${at}`],
})
function source(answer: () => Promise<unknown>) {
  const all = vi.fn((_campaign: string) => answer())
  const one = vi.fn(async (_campaign: string, wanted: { id: string }) => ({ alone: wanted.id }))
  return { all, one, load: createIndexBatch({ all, one }) }
}

describe('RYT-288 the rule indexes of a campaign', () => {
  it('those asked for together come in one answer, each with its own', async () => {
    const { all, one, load } = source(async () => [row(1), row(1, 'classes'), row(2)])
    const got = await Promise.all([
      load('c', pack(1)),
      load('c', pack(1, 'classes')),
      load('c', pack(2)),
    ])
    expect(got).toEqual([row(1), row(1, 'classes'), row(2)])
    expect(all).toHaveBeenCalledTimes(1)
    expect(one).not.toHaveBeenCalled()
  })

  it('one alone is asked for alone, and so is each campaign', async () => {
    const { all, one, load } = source(async () => [])
    await Promise.all([load('c', pack(1)), load('d', pack(1))])
    expect(all).not.toHaveBeenCalled()
    expect(one.mock.calls.map(([campaign]) => campaign)).toEqual(['c', 'd'])
  })

  it('what the answer lacks, or has at another version, is asked for on its own', async () => {
    const { one, load } = source(async () => [row(1), row(2, 'spells', 7)])
    const got = await Promise.all([load('c', pack(1)), load('c', pack(2)), load('c', pack(3))])
    expect(got).toEqual([row(1), { alone: pack(2).id }, { alone: pack(3).id }])
    expect(one).toHaveBeenCalledTimes(2)
  })

  it('not to be had in one answer: each on its own', async () => {
    const { one, load } = source(async () => null)
    await Promise.all([load('c', pack(1)), load('c', pack(2))])
    expect(one).toHaveBeenCalledTimes(2)
  })

  it('a failure reaches every one that waited, and the next time is asked again', async () => {
    const answers = [
      () => Promise.reject(new Error('unavailable')),
      () => Promise.resolve([row(1), row(2)]),
    ]
    const { one, load } = source(() => answers.shift()!())
    const both = () => Promise.allSettled([load('c', pack(1)), load('c', pack(2))])
    expect((await both()).map(({ status }) => status)).toEqual(['rejected', 'rejected'])
    expect((await both()).map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled'])
    expect(one).not.toHaveBeenCalled()
  })

  it('an answer that cannot be read is a failure, not an empty glossary', async () => {
    const { load } = source(async () => [{ pack: 'x' }])
    const got = await Promise.allSettled([load('c', pack(1)), load('c', pack(2))])
    expect(got.every(({ status }) => status === 'rejected')).toBe(true)
  })
})
