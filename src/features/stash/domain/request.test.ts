import { describe, expect, it } from 'vitest'
import { failed, isHeld, isRefusal, latest, sent } from './request'

const rope = sent({ kind: 'take', what: 'rope' }, 'one')
describe('a write and what is known of it', () => {
  it('holds what was on screen while it is on its way or has no answer', () => {
    expect(isHeld(null)).toBe(false)
    expect(isHeld(rope)).toBe(true)
    expect(isHeld(failed(rope, 'lost', true))).toBe(true)
    expect(isHeld(failed(rope, 'gone', true))).toBe(false)
  })
  it('says nothing was moved only when it is known', () => {
    expect(failed(rope, 'offline', false)).toMatchObject({ state: 'refused', reason: 'offline' })
    // It left once without an answer: a retry that cannot leave does not make it undone.
    const lost = failed(rope, 'lost', true)
    const again = sent(lost.action, lost.id, lost.doubt)
    expect(failed(again, 'offline', false)).toMatchObject({
      id: 'one',
      state: 'lost',
      reason: 'lost',
    })
    // The server's own word on the same request does.
    expect(failed(again, 'less', true)).toMatchObject({ state: 'refused', doubt: false })
  })
  it.each([
    ['P0001', true],
    ['42501', true],
    ['PGRST301', true],
    ['', false],
    [undefined, false],
    [23, false],
    ['PGRST003', false],
    ['08006', false],
    ['57P01', false],
  ])('a failure with the code %s is a refusal: %s', (code, refusal) =>
    expect(isRefusal(code)).toBe(refusal),
  )
  it('a slow answer never takes back a newer stash', () => {
    const newer = { revision: 5 }
    expect(latest(newer, { revision: 4 })).toBe(newer)
    expect(latest(newer, { revision: 6 }).revision).toBe(6)
    expect(latest(undefined, { revision: 1 }).revision).toBe(1)
  })
})
