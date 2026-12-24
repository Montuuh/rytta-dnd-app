import { describe, expect, it } from 'vitest'
import { pushState, type PushFacts } from './state'

const now = Date.parse('2027-01-06T22:00:00Z')
const device = (on: boolean, muted_until: string | null = null) => ({
  id: '90000000-0000-4000-8000-000000000001',
  switches: { turn: on, gift: false, show: false, next: false, join: false },
  muted_until,
})
/** An open Android phone with the turn's notices on; each row changes what it is about. */
const facts = (change: Partial<PushFacts>): PushFacts => ({
  open: true,
  api: true,
  apple: null,
  permission: 'granted',
  device: device(true),
  online: true,
  now,
  busy: false,
  failed: null,
  ...change,
})
/** Everything below a row holds too, so each case also proves the order. */
const from = {
  failed: { failed: 'save', device: null, permission: 'default' },
  offline: { online: false, failed: 'save', device: null, permission: 'default' },
  busy: { busy: true, online: false, failed: 'save', device: null, permission: 'default' },
  denied: { permission: 'denied', busy: true, online: false, failed: 'save', device: null },
} satisfies Record<string, Partial<PushFacts>>

describe('pushState (RYT-264): the first row that applies wins', () => {
  it.each<[string, Partial<PushFacts>, ReturnType<typeof pushState>]>([
    ['1 closed', { ...from.denied, open: false, api: false, apple: 'browser' }, { at: 'hidden' }],
    ['1 not known yet', { ...from.denied, open: null }, { at: 'hidden' }],
    [
      '2 iPhone in the browser',
      { ...from.denied, api: false, apple: 'browser' },
      { at: 'install' },
    ],
    ['3 no API', { ...from.denied, api: false }, { at: 'unsupported', old: false }],
    [
      '3 an old iPhone, installed',
      { ...from.denied, api: false, apple: 'installed' },
      { at: 'unsupported', old: true },
    ],
    ['4 refused in the phone', from.denied, { at: 'refused' }],
    ['5 on its way', from.busy, { at: 'working' }],
    ['6 without signal', from.offline, { at: 'offline' }],
    ['7 failed', from.failed, { at: 'error', why: 'save' }],
    ['7 unanswered', { failed: 'unanswered' }, { at: 'error', why: 'unanswered' }],
    ['7 not subscribed', { failed: 'subscribe' }, { at: 'error', why: 'subscribe' }],
    ['8 never asked', { device: null, permission: 'default' }, { at: 'ask' }],
    ['9 allowed, no device', { device: null }, { at: 'off' }],
    ['9 its switch is off', { device: device(false) }, { at: 'off' }],
    ['10 on', {}, { at: 'on', mutedUntil: null }],
    [
      '10 on and silenced',
      { device: device(true, '2027-01-07T08:00:00+00:00') },
      { at: 'on', mutedUntil: '2027-01-07T08:00:00+00:00' },
    ],
    [
      '10 the silence is over',
      { device: device(true, '2027-01-06T22:00:00+00:00') },
      { at: 'on', mutedUntil: null },
    ],
  ])('%s', (_name, change, expected) => {
    expect(pushState(facts(change), 'turn')).toEqual(expected)
  })
  it('reads the switch of its own kind', () => {
    expect(pushState(facts({}), 'gift')).toEqual({ at: 'off' })
  })
  it('an installed iPhone with the API is as any other', () => {
    expect(pushState(facts({ apple: 'installed' }), 'turn').at).toBe('on')
  })
})
