import { describe, expect, it } from 'vitest'
import { kitLineState, type KitLineInput, type KitLineOrigin, type KitLinePhase } from './kit-line'
import type { KitErrorReason } from './kit-review'

const base: KitLineInput = {
  origin: 'none',
  phase: 'idle',
  failure: null,
  missingCount: 0,
  ready: true,
  encumbered: false,
  gold: 21,
  canRetry: false,
}
const line = (over: Partial<KitLineInput>) => kitLineState({ ...base, ...over })

describe('RYT-247 the line under the name', () => {
  it('holds its place while the creation claim is on its way', () => {
    expect(line({ origin: 'creation', phase: 'inFlight' })).toEqual({ kind: 'reserved' })
    expect(line({ origin: 'creation', phase: 'succeeded', ready: false })).toEqual({
      kind: 'reserved',
    })
  })

  it('changes nothing while a claim from the list is on its way', () => {
    expect(line({ origin: 'list', phase: 'inFlight' })).toEqual({ kind: 'unchanged' })
    expect(line({ origin: 'list', phase: 'succeeded', ready: false })).toEqual({
      kind: 'unchanged',
    })
  })

  it('keeps the trouble text with a busy button while asking again', () => {
    expect(line({ origin: 'retry', phase: 'inFlight', failure: 'unavailable' })).toEqual({
      kind: 'trouble',
      reason: 'unavailable',
      retry: 'busy',
      focus: null,
    })
  })

  it('says why a claim failed, offering to ask again only when that can help', () => {
    expect(
      line({ origin: 'creation', phase: 'failed', failure: 'unavailable', canRetry: true }),
    ).toEqual({ kind: 'trouble', reason: 'unavailable', retry: 'offer', focus: 'line' })
    expect(
      line({ origin: 'list', phase: 'failed', failure: 'unavailable', canRetry: true }),
    ).toEqual({ kind: 'trouble', reason: 'unavailable', retry: 'offer', focus: 'button' })
    expect(
      line({ origin: 'retry', phase: 'failed', failure: 'unavailable', canRetry: true }),
    ).toEqual({ kind: 'trouble', reason: 'unavailable', retry: 'offer', focus: 'button' })
    // A final refusal is explained, with nothing to press.
    expect(line({ origin: 'list', phase: 'failed', failure: 'limit', canRetry: true })).toEqual({
      kind: 'trouble',
      reason: 'limit',
      retry: null,
      focus: 'line',
    })
    expect(line({ origin: 'creation', phase: 'failed', failure: 'unavailable' })).toEqual({
      kind: 'trouble',
      reason: 'unavailable',
      retry: null,
      focus: 'line',
    })
  })

  it('says ready, with the gold and the load, or how many things are left, on fresh reads', () => {
    for (const origin of ['creation', 'list', 'retry'] as const) {
      expect(line({ origin, phase: 'succeeded', encumbered: true })).toEqual({
        kind: 'ready',
        gold: 21,
        encumbered: true,
        focus: true,
      })
      expect(line({ origin, phase: 'succeeded', missingCount: 2 })).toEqual({
        kind: 'missing',
        count: 2,
        focus: true,
      })
    }
    expect(
      line({ origin: 'retry', phase: 'succeeded', ready: false, failure: 'unavailable' }),
    ).toEqual({ kind: 'trouble', reason: 'unavailable', retry: 'busy', focus: null })
  })

  it('on a later visit says nothing, unless a failure is left unresolved', () => {
    expect(line({})).toEqual({ kind: 'nothing' })
    expect(line({ missingCount: 3 })).toEqual({ kind: 'nothing' })
    expect(line({ failure: 'unavailable', canRetry: true })).toEqual({
      kind: 'trouble',
      reason: 'unavailable',
      retry: 'offer',
      focus: null,
    })
  })

  it('never says the kit failed while a claim is on its way, except when asking again', () => {
    const origins: KitLineOrigin[] = ['creation', 'list', 'retry', 'none']
    const failures: (KitErrorReason | null)[] = [null, 'unavailable', 'limit', 'notNew']
    for (const origin of origins)
      for (const failure of failures)
        for (const canRetry of [true, false])
          for (const missingCount of [0, 2]) {
            const shown = line({ origin, phase: 'inFlight', failure, canRetry, missingCount })
            if (origin === 'retry') expect(shown.kind).toBe('trouble')
            else expect(shown.kind).not.toBe('trouble')
          }
  })

  it('reaches the trouble text only from a failure', () => {
    const phases: KitLinePhase[] = ['idle', 'inFlight', 'succeeded', 'failed']
    for (const phase of phases)
      for (const origin of ['creation', 'list', 'none'] as const)
        for (const ready of [true, false]) {
          const shown = line({ origin, phase, ready, failure: null, missingCount: 1 })
          expect(shown.kind === 'trouble').toBe(phase === 'failed')
        }
  })
})
