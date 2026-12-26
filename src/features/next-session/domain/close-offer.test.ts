import { describe, expect, it } from 'vitest'
import { closeOffer } from './close-offer'
import { closeNextSchema, type LastDate } from './next-session'
import { dmState, nextDate } from './state.fixture'

const last = (day: string): LastDate => ({
  day,
  time: '19:30',
  time_zone: 'Europe/Madrid',
  place: 'Casa de Olga',
})
const over = (day: string) => dmState({ next: null, people: [], last: last(day) })

describe('closeOffer', () => {
  it.each([
    ['tonight’s session', dmState(), '2027-01-07', '2027-01-14'],
    ['tonight’s, after midnight', dmState(), '2027-01-08', '2027-01-14'],
    ['over tonight', over('2027-01-07'), '2027-01-07', '2027-01-14'],
    ['ten days ago', over('2027-01-07'), '2027-01-17', '2027-01-21'],
    ['fourteen days ago', over('2027-01-07'), '2027-01-21', '2027-01-28'],
  ])('%s: a week on', (_name, state, today, day) => {
    expect(closeOffer(state, today)).toMatchObject({ kind: 'week', draft: { day } })
  })

  it('copies the hour, the zone and the place, never the note', () => {
    const draft = {
      day: '2027-01-14',
      time: '19:00',
      zone: 'Europe/Madrid',
      place: 'Casa de Olga',
      note: '',
    }
    const state = dmState({ next: nextDate({ note: 'Traed dados' }) })
    expect(closeOffer(state, '2027-01-07')).toEqual({ kind: 'week', draft })
    const requestId = 'c0000000-0000-4000-8000-000000000001'
    expect(closeNextSchema.parse({ draft, requestId })).toEqual({ draft, requestId })
  })

  it.each([
    ['nothing before', dmState({ next: null, people: [] }), '2027-01-07'],
    ['fifteen days ago', over('2027-01-07'), '2027-01-22'],
  ])('%s: no date to copy', (_name, state, today) => {
    expect(closeOffer(state, today)).toEqual({ kind: 'empty' })
  })

  it('leaves a date ahead alone', () => {
    const state = dmState()
    expect(closeOffer(state, '2027-01-06')).toEqual({ kind: 'already', date: state.next })
  })
})
