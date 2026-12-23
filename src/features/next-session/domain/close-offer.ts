import type { DateDraft, NextDate, NextSession } from './next-session'
import { daysBetween, weekAfter } from './when'

/** After this many days the last date says nothing about the next one. */
const recentDays = 14

export type CloseOffer =
  /** The same weekday, hour and place, a week on. */
  | { kind: 'week'; draft: DateDraft }
  | { kind: 'empty' }
  /** There is a date ahead already. */
  | { kind: 'already'; date: NextDate }

/** RYT-263 (F7): what the last step of the close offers. `today` is the day in the session's zone. */
export function closeOffer(state: NextSession, today: string): CloseOffer {
  if (state.next && state.next.day > today) return { kind: 'already', date: state.next }
  const base = state.next ?? state.last
  if (!base || daysBetween(base.day, today) > recentDays) return { kind: 'empty' }
  return {
    kind: 'week',
    draft: {
      day: weekAfter(base.day, today),
      time: base.time,
      zone: base.time_zone,
      place: base.place,
      // The note was for that day.
      note: '',
    },
  }
}
