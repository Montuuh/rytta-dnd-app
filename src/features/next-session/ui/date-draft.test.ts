import { describe, expect, it } from 'vitest'
import { dmState, nextDate } from '../domain/state.fixture'
import { draftOf, erasesAnswers, isStale, sameDraft, seenOf, startDraft } from './date-draft'

const before = Date.parse('2026-12-22T09:00:00Z')
const after = Date.parse('2027-01-08T09:00:00Z')
const seen = seenOf(nextDate())
const last = { day: '2027-01-07', time: '20:30', time_zone: 'Europe/Madrid', place: 'Casa de Koka' }

describe('RYT-263 where the form starts', () => {
  it('from the date there is, in its own zone', () => {
    const date = nextDate({ time_zone: 'America/Mexico_City', note: 'Traed dados' })
    expect(startDraft(dmState({ next: date }), date, 'Europe/Madrid')).toEqual({
      day: '2027-01-07',
      time: '19:00',
      zone: 'America/Mexico_City',
      place: 'Casa de Koka',
      note: 'Traed dados',
    })
  })
  it('from the last hour and place, without a day, or from seven in the evening', () => {
    const none = { day: null, zone: 'Europe/Madrid', note: '' }
    expect(startDraft(dmState({ next: null, last }), null, 'Europe/Madrid')).toEqual({
      ...none,
      time: '20:30',
      place: 'Casa de Koka',
    })
    expect(startDraft(dmState({ next: null }), null, 'Europe/Madrid')).toEqual({
      ...none,
      time: '19:00',
      place: '',
    })
  })
  it('spaces around a text are not a change', () => {
    const draft = draftOf(nextDate())
    expect(sameDraft(draft, { ...draft, place: ' Casa de Koka ' })).toBe(true)
    expect(sameDraft(draft, { ...draft, time: '19:30' })).toBe(false)
  })
})

describe('RYT-263 whether another DM was here', () => {
  const mine = { ...draftOf(nextDate()), day: '2027-01-09' }
  it('says so when the date is another, corrected, new or gone', () => {
    const moved = nextDate({ revision: 4, day: '2027-01-12' })
    expect(isStale(seen, dmState(), before, mine)).toBe(false)
    expect(isStale(seen, dmState({ next: moved }), before, mine)).toBe(true)
    expect(isStale(null, dmState(), before, mine)).toBe(true)
    expect(isStale(seen, dmState({ next: null }), before, mine)).toBe(true)
    expect(isStale(null, dmState({ next: null }), before, mine)).toBe(false)
  })
  it('not when the date ended by itself, on this clock or on the server’s', () => {
    expect(isStale(seen, dmState(), after, mine)).toBe(false)
    expect(isStale(seen, dmState({ next: null, last }), after, mine)).toBe(false)
  })
  it('not when what is there is what this DM wrote, its answer lost on the way', () => {
    const kept = nextDate({ revision: 4, day: '2027-01-09' })
    expect(isStale(seen, dmState({ next: kept }), before, mine)).toBe(false)
  })
})

describe('RYT-263 whether the answers go', () => {
  it('only with another day, and somebody who had answered', () => {
    const state = dmState()
    expect(erasesAnswers(state, nextDate(), '2027-01-09')).toBe(true)
    expect(erasesAnswers(state, nextDate(), '2027-01-07')).toBe(false)
    expect(erasesAnswers(state, nextDate(), null)).toBe(false)
    expect(erasesAnswers(state, null, '2027-01-09')).toBe(false)
    const silent = dmState({ people: state.people.map((one) => ({ ...one, answer: null })) })
    expect(erasesAnswers(silent, nextDate(), '2027-01-09')).toBe(false)
  })
})
