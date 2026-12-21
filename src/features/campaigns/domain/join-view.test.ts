import { describe, expect, it } from 'vitest'
import {
  codeFromInput,
  initialsOf,
  joinPeople,
  joinScreen,
  type JoinScreenInput,
} from './join-view'

const success = (
  status: 'open' | 'pending' | 'invited' | 'member' | 'refused' | 'full' | 'unknown',
) => ({ state: 'success', status }) as const
const input = (over: Partial<JoinScreenInput>): JoinScreenInput => ({
  preview: success('open'),
  outcome: null,
  request: null,
  ...over,
})

describe('codeFromInput', () => {
  it('keeps a typed or pasted code in the shape the server accepts', () => {
    expect(codeFromInput('K7M 2QX')).toBe('K7M2QX')
    expect(codeFromInput('k7m-2qx')).toBe('K7M2QX')
    expect(codeFromInput(' k7m2qx\n')).toBe('K7M2QX')
  })

  it('reads the code of a pasted table link', () => {
    expect(codeFromInput('https://rytta.app/unirse/K7M2QX')).toBe('K7M2QX')
    expect(codeFromInput('Únete: https://rytta.app/unirse/k7m2qx?x=1 hoy')).toBe('K7M2QX')
  })

  it('drops look-alikes and foreign characters and stops at six', () => {
    expect(codeFromInput('O0I1LU')).toBe('')
    expect(codeFromInput('K7M2QXAB')).toBe('K7M2QX')
    expect(codeFromInput('ñ%K7')).toBe('K7')
  })
})

describe('joinScreen', () => {
  it('follows the preview while nothing was asked', () => {
    expect(joinScreen(input({ preview: { state: 'pending', paused: false } }))).toBe('loading')
    expect(joinScreen(input({ preview: { state: 'pending', paused: true } }))).toBe('offline')
    expect(joinScreen(input({}))).toBe('confirm')
    expect(joinScreen(input({ preview: success('invited') }))).toBe('invited')
    expect(joinScreen(input({ preview: success('pending') }))).toBe('waiting')
    expect(joinScreen(input({ preview: success('member') }))).toBe('member')
    expect(joinScreen(input({ preview: success('refused') }))).toBe('refused')
    expect(joinScreen(input({ preview: success('full') }))).toBe('full')
    expect(joinScreen(input({ preview: success('unknown') }))).toBe('unknown')
  })

  it('names a failed preview by its reason', () => {
    const failed = (
      reason: 'too-many-attempts' | 'forbidden' | 'offline' | 'invalid-code' | 'unavailable',
    ) => joinScreen(input({ preview: { state: 'error', reason } }))
    expect(failed('too-many-attempts')).toBe('too-many-attempts')
    expect(failed('forbidden')).toBe('forbidden')
    expect(failed('offline')).toBe('offline')
    expect(failed('invalid-code')).toBe('unknown')
    expect(failed('unavailable')).toBe('error')
  })

  it('lets the answer to the request win over the preview', () => {
    expect(joinScreen(input({ outcome: 'pending' }))).toBe('waiting')
    expect(joinScreen(input({ preview: success('invited'), outcome: 'member' }))).toBe('member')
    expect(joinScreen(input({ outcome: 'refused' }))).toBe('refused')
    expect(joinScreen(input({ outcome: 'full' }))).toBe('full')
    expect(joinScreen(input({ outcome: 'unknown' }))).toBe('unknown')
  })

  it('lets the decision on a waiting request win over everything', () => {
    expect(joinScreen(input({ outcome: 'pending', request: 'pending' }))).toBe('waiting')
    expect(joinScreen(input({ outcome: 'pending', request: 'accepted' }))).toBe('accepted')
    expect(joinScreen(input({ outcome: 'pending', request: 'refused' }))).toBe('refused')
    expect(joinScreen(input({ outcome: 'pending', request: 'lapsed' }))).toBe('lapsed')
    expect(joinScreen(input({ outcome: 'pending', request: 'withdrawn' }))).toBe('withdrawn')
    expect(joinScreen(input({ preview: success('pending'), request: 'accepted' }))).toBe('accepted')
  })

  it('ignores a stale request row while nothing waits', () => {
    expect(joinScreen(input({ request: 'refused' }))).toBe('confirm')
    expect(joinScreen(input({ outcome: 'member', request: 'pending' }))).toBe('member')
  })
})

describe('joinPeople', () => {
  it('lists the DMs first and counts who has no shared name', () => {
    expect(joinPeople(['Enric'], ['Marta', 'Iván'], 3)).toEqual({
      names: ['Enric', 'Marta', 'Iván'],
      more: 0,
    })
    expect(joinPeople(['Enric'], ['Marta'], 6)).toEqual({ names: ['Enric', 'Marta'], more: 4 })
    expect(joinPeople([], [], 0)).toEqual({ names: [], more: 0 })
  })
})

describe('initialsOf', () => {
  it('takes the first letters of the first two words', () => {
    expect(initialsOf('Enric')).toBe('E')
    expect(initialsOf('  marta   ruiz  soler')).toBe('MR')
    expect(initialsOf('Ángel')).toBe('Á')
    expect(initialsOf('')).toBe('?')
  })
})
