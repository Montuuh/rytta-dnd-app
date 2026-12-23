import type { DateDraft, NextDate, NextSession } from '../domain/next-session'
import { addDays, nextPhase } from '../domain/when'

/** RYT-263: a date while the DM writes it: the day comes last, and nobody chooses it for them. */
export type DayDraft = Omit<DateDraft, 'day'> & { day: string | null }

export const isWhole = (draft: DayDraft): draft is DateDraft => draft.day !== null

/** The date that still stands; one that is over is only where the next form starts from. */
export const standing = ({ next }: NextSession, now: number): NextDate | null =>
  nextPhase(next, now) === 'none' ? null : next

export type Seen = Pick<NextDate, 'id' | 'revision'> | null
export const seenOf = (date: NextDate | null): Seen =>
  date && { id: date.id, revision: date.revision }

export const draftOf = (date: NextDate): DateDraft => ({
  day: date.day,
  time: date.time,
  zone: date.time_zone,
  place: date.place,
  note: date.note,
})

/** Where the form starts: the date there is, or a new one at the last hour and place. */
export const startDraft = (state: NextSession, date: NextDate | null, zone: string): DayDraft =>
  date
    ? draftOf(date)
    : {
        day: null,
        time: state.last?.time ?? '19:00',
        zone,
        place: state.last?.place ?? '',
        note: '',
      }

export const sameDraft = (a: DayDraft, b: DayDraft) =>
  a.day === b.day &&
  a.time === b.time &&
  a.zone === b.zone &&
  a.place.trim() === b.place.trim() &&
  a.note.trim() === b.note.trim()

/**
 * Another DM set, corrected or removed the date since `seen`. One that ended by itself is not that,
 * nor one that says what `draft` says: it is this DM's own, whose answer was lost on the way.
 */
export const isStale = (seen: Seen, state: NextSession, now: number, draft: DayDraft) => {
  const date = standing(state, now)
  if (date)
    return (
      (date.id !== seen?.id || date.revision !== seen.revision) && !sameDraft(draft, draftOf(date))
    )
  return seen !== null && !state.next && !state.last
}

/** Moving to another day takes the answers away; correcting the same day does not. */
export const erasesAnswers = (state: NextSession, date: NextDate | null, day: string | null) =>
  date !== null && day !== null && day !== date.day && state.people.some(({ answer }) => answer)

/** The furthest day a date can be set, as the server allows. */
export const furthestDay = (today: string) => addDays(today, 365)
