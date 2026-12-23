import { describe, expect, it } from 'vitest'
import type { PushState } from '../domain/state'
import { elsewhere, lineLook } from './line-look'

const on: PushState = { at: 'on', mutedUntil: null }

describe('the line under a card', () => {
  it.each<[PushState, string | null, string | null]>([
    [{ at: 'hidden' }, null, null],
    [{ at: 'install' }, 'offer', 'offer'],
    [{ at: 'unsupported', old: true }, null, null],
    [{ at: 'refused' }, null, 'refused'],
    [{ at: 'offline' }, null, null],
    [{ at: 'working' }, null, 'working'],
    [{ at: 'error', why: 'unanswered' }, 'error', 'error'],
    [{ at: 'ask' }, 'offer', 'offer'],
    [{ at: 'off' }, 'offer', 'offer'],
    [on, null, 'on'],
  ])('%j: %s on arriving, %s once touched', (state, arriving, touched) => {
    expect(lineLook(state, false)).toBe(arriving)
    expect(lineLook(state, true)).toBe(touched)
  })
  it('leaves to Ajustes what Ajustes is changing', () => {
    expect(elsewhere({ at: 'working' }, on, true)).toBe(true)
    expect(elsewhere({ at: 'working' }, { at: 'off' }, false)).toBe(true)
    expect(elsewhere({ at: 'error', why: 'save' }, on, true)).toBe(true)
    expect(elsewhere({ at: 'working' }, { at: 'off' }, true)).toBe(false)
    expect(elsewhere({ at: 'error', why: 'subscribe' }, on, true)).toBe(false)
  })
})
