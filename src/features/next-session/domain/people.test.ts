import { describe, expect, it } from 'vitest'
import { nextSessionReason, nextSessionSchema } from './next-session'
import { asPlayer, awayOf, withAnswer } from './people'
import { dmState, ilse, nextDate } from './state.fixture'

describe('asPlayer', () => {
  it('shows the table as that Player would read it', () => {
    const seen = asPlayer(dmState({ next: nextDate({ started: true, answers_open: false }) }), ilse)
    expect(seen.dm).toBe(false)
    expect(seen.can_answer).toBe(false)
    expect(seen.people.map((person) => person.me)).toEqual([false, false, true, false])
    expect(seen.people.map((person) => person.user_id)).toEqual([null, null, ilse, null])
    expect(JSON.stringify(seen)).not.toMatch(/absent|started/)
    expect(nextSessionSchema.parse(seen)).toEqual(seen)
  })

  it('without a Player chosen nobody is oneself, and the last date stays with the DM', () => {
    const last = { day: '2026-12-10', time: '19:00', time_zone: 'Europe/Madrid', place: '' }
    expect(asPlayer(dmState(), null).people.some((person) => person.me)).toBe(false)
    expect(asPlayer(dmState({ next: null, people: [], last }), ilse)).toMatchObject({
      next: null,
      last: null,
    })
  })
})

describe('awayOf', () => {
  const state = dmState()
  const sael = state.people[1]!
  const withSael = (patch: Partial<typeof sael>) =>
    dmState({ people: state.people.with(1, { ...sael, ...patch }) })
  it.each([
    ['said no', state, ['offer']],
    [
      'left absent already',
      withSael({ character: { ...sael.character!, absent: true } }),
      ['away'],
    ],
    ['no character', withSael({ character: null }), []],
    ['has not answered', withSael({ answer: null }), []],
    ['a Player looks', asPlayer(state, ilse), []],
    ['no date', dmState({ next: null }), []],
  ])('%s', (_name, input, lines) => {
    expect(awayOf(input).map((line) => line.state)).toEqual(lines)
  })
  it('names the character', () => {
    expect(awayOf(state)).toEqual([
      { characterId: sael.character!.id, name: 'Sael', state: 'offer' },
    ])
  })
})

describe('withAnswer', () => {
  const mine = dmState({
    dm: false,
    people: dmState().people.map((person, at) => ({ ...person, me: at === 2 })),
  })
  const session = { id: nextDate().id, day_revision: 2 }
  it('changes one’s own answer and nobody else’s', () => {
    const said = withAnswer(mine, { session, answer: 'yes', note: ' Tarde ' })
    expect(said.people[2]).toMatchObject({ answer: 'yes', note: 'Tarde' })
    expect(said.people.toSpliced(2, 1)).toEqual(mine.people.toSpliced(2, 1))
  })
  it.each([
    ['another day', { ...session, day_revision: 1 }],
    ['another session', { ...session, id: 'd0000000-0000-4000-8000-000000000009' }],
  ])('says nothing of %s', (_name, other) => {
    expect(withAnswer(mine, { session: other, answer: 'yes', note: '' })).toBe(mine)
  })
})

it.each([
  ['Stale revision', 'stale'],
  ['Answers closed', 'closed'],
  ['Invalid date', 'date'],
  ['Forbidden', 'forbidden'],
  ['Too many requests', 'many'],
  ['TypeError: Failed to fetch', 'unavailable'],
  ['Request mismatch', 'unavailable'],
])('the server says "%s": %s', (message, reason) => {
  expect(nextSessionReason(message)).toBe(reason)
})
