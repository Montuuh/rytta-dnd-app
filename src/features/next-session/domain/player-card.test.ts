import { describe, expect, it } from 'vitest'
import type { NextDate, NextPerson, NextSession } from './next-session'
import { asPlayer } from './people'
import { playerCard, type PlayerCardInput } from './player-card'
import { dmState, ilse, nextDate } from './state.fixture'

const ahead = Date.parse('2026-12-22T09:00:00Z')
const evening = Date.parse('2027-01-07T17:00:00Z')

/** As Ilse reads it. */
function table(me: Partial<NextPerson> = {}, next: Partial<NextDate> = {}): NextSession {
  const seen = asPlayer(dmState({ next: nextDate(next) }), ilse)
  return {
    ...seen,
    can_answer: seen.next!.answers_open,
    people: seen.people.map((person) => (person.me ? { ...person, ...me } : person)),
  }
}
const card = (state: NextSession | undefined, input: Partial<PlayerCardInput> = {}) =>
  playerCard({ state, failed: false, now: ahead, room: false, editing: false, ...input })

describe('playerCard', () => {
  it.each([
    ['loading, nothing remembered', {}, 'hidden'],
    ['loading, room remembered', { room: true }, 'room'],
    ['failed, nothing remembered', { failed: true }, 'hidden'],
    ['failed, room remembered', { failed: true, room: true }, 'error'],
  ])('%s', (_name, input, kind) => {
    expect(card(undefined, input)).toEqual({ kind })
  })

  it.each([
    ['no date', { ...table(), next: null, people: [] }, ahead],
    ['over', table(), Date.parse('2027-01-07T23:00:00Z')],
    ['the DM’s own Grupo', dmState(), ahead],
  ])('%s: only "La última vez"', (_name, state, now) => {
    expect(card(state, { now, room: true })).toEqual({ kind: 'hidden' })
  })

  const asked = {
    kind: 'date',
    plate: 'plain',
    answer: null,
    controls: 'ask',
    fillYes: true,
    calendar: false,
    note: 'none',
  }
  const going = { ...asked, answer: 'yes', controls: 'line', fillYes: false, calendar: true }
  const yes = { answer: 'yes' } as const
  it.each<[string, NextSession, Partial<PlayerCardInput>, object]>([
    ['no answer', table(), {}, asked],
    ['no character', table({ character: null }), {}, { ...asked, fillYes: false }],
    ['moved', table({}, { moved_from: '2027-01-05' }), {}, { ...asked, plate: 'moved' }],
    ['moved, answered', table(yes, { moved_from: '2027-01-05' }), {}, { ...going, note: 'offer' }],
    ['going', table(yes), {}, { ...going, note: 'offer' }],
    ['going, a note', table({ ...yes, note: 'Tarde' }), {}, { ...going, note: 'shown' }],
    [
      'not going',
      table({ answer: 'no' }),
      {},
      { ...going, answer: 'no', calendar: false, note: 'offer' },
    ],
    [
      'changing',
      table({ ...yes, note: 'Tarde' }),
      { editing: true },
      { ...going, controls: 'edit', calendar: false },
    ],
    ['changing without an answer yet', table(), { editing: true }, asked],
    ['today', table(), { now: evening }, { ...asked, plate: 'today' }],
    [
      'moved to today',
      table({}, { moved_from: '2027-01-05' }),
      { now: evening },
      { ...asked, plate: 'today' },
    ],
    ['today, going', table(yes), { now: evening }, { ...going, plate: 'today', note: 'offer' }],
    [
      'started',
      table({ ...yes, note: 'Tarde' }, { answers_open: false }),
      { now: evening, editing: true },
      { ...going, plate: 'today', controls: 'none', calendar: false, note: 'shown' },
    ],
    [
      'past midnight',
      table(yes, { over_at: '2027-01-08T03:00:00Z' }),
      { now: Date.parse('2027-01-08T00:30:00Z') },
      { ...going, controls: 'none', calendar: false },
    ],
    ['failed with data', table(yes), { failed: true }, { ...going, note: 'offer' }],
    [
      'the Player view',
      asPlayer(dmState(), ilse),
      {},
      { ...asked, controls: 'none', fillYes: false },
    ],
    [
      'the Player view of nobody',
      asPlayer(dmState(), null),
      {},
      { ...asked, controls: 'none', fillYes: false },
    ],
  ])('%s', (_name, state, input, view) => {
    expect(card(state, input)).toEqual(view)
  })
})
