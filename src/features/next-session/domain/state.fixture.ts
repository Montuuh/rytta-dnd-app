import type { NextDate, NextPerson, NextSession } from './next-session'

/** An invented table for the unit tests: the DM's answer about Thursday 7 January 2027 in Madrid. */
export const ilse = '10000000-0000-4000-8000-000000000003'

export const nextDate = (patch: Partial<NextDate> = {}): NextDate => ({
  id: 'd0000000-0000-4000-8000-000000000001',
  revision: 3,
  day_revision: 2,
  day_set_at: '2026-12-20T10:00:00+00:00',
  starts_at: '2027-01-07T18:00:00+00:00',
  updated_at: '2026-12-21T10:00:00.123456+00:00',
  over_at: '2027-01-07T23:00:00+00:00',
  time_zone: 'Europe/Madrid',
  day: '2027-01-07',
  time: '19:00',
  place: 'Casa de Koka',
  note: '',
  moved_from: null,
  answers_open: true,
  started: false,
  ...patch,
})

const person = (
  at: number,
  name: string,
  class_key: string,
  patch: Partial<NextPerson> = {},
): NextPerson => ({
  me: false,
  user_id: `10000000-0000-4000-8000-00000000000${at}`,
  name: null,
  character: { id: `40000000-0000-4000-8000-00000000000${at}`, name, class_key, absent: false },
  answer: null,
  note: '',
  ...patch,
})

export const dmState = (patch: Partial<NextSession> = {}): NextSession => ({
  now: '2026-12-22T09:00:00+00:00',
  dm: true,
  can_answer: false,
  next: nextDate(),
  people: [
    person(1, 'Bruna', 'cleric', { answer: 'yes', note: 'Llego a las 20:00' }),
    person(2, 'Sael', 'ranger', { answer: 'no' }),
    person(3, 'Ilse', 'wizard'),
    person(4, 'Tomás', 'fighter'),
  ],
  last: null,
  ...patch,
})
