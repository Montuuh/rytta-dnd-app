import type { i18n as I18n } from 'i18next'
import type { NextDate } from './next-session'

/**
 * RYT-263: the calendar of the next session. Everything here is pure: the moment and the zones
 * come in as arguments, days are 'YYYY-MM-DD' and hours 'HH:MM' on the wall where it is played.
 * "Today" is always the session's day in the session's zone, never a block of 24 hours.
 */

const dayMs = 24 * 60 * 60_000
const noon = (day: string) => new Date(`${day}T12:00:00Z`)
const isoDay = (at: number) => new Date(at).toISOString().slice(0, 10)

/** What a clock on the wall of `zone` shows. A zone this browser does not know reads as UTC. */
function wallClock(at: number, zone: string): { day: string; time: string } {
  const read = (timeZone: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(at)
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = read(zone)
  } catch {
    parts = read('UTC')
  }
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? ''
  return {
    day: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  }
}

/** The calendar day of a moment in a zone. */
export const dayIn = (at: number, zone: string) => wallClock(at, zone).day

/** Calendar days from one to the other: a change of hour in between does not count. */
export const daysBetween = (from: string, to: string) =>
  Math.round((noon(to).getTime() - noon(from).getTime()) / dayMs)

export const addDays = (day: string, count: number) => isoDay(noon(day).getTime() + count * dayMs)

/** The server's moment: what it said, plus what has gone by on this device since. */
export const serverClock = (serverNow: string, receivedAt: number, at: number) =>
  Date.parse(serverNow) + Math.max(0, at - receivedAt)

export type NextPhase = 'none' | 'ahead' | 'today'

/** A game that runs past midnight is still today's until it is over. */
export function nextPhase(
  next: Pick<NextDate, 'day' | 'time_zone' | 'over_at' | 'started'> | null,
  now: number,
): NextPhase {
  if (!next || now >= Date.parse(next.over_at)) return 'none'
  return next.started || dayIn(now, next.time_zone) >= next.day ? 'today' : 'ahead'
}

export type Countdown = { kind: 'today' | 'tomorrow' } | { kind: 'days'; count: number }

/** Null once its day has gone by. */
export function countdown(
  next: Pick<NextDate, 'day' | 'time_zone'>,
  now: number,
): Countdown | null {
  const count = daysBetween(dayIn(now, next.time_zone), next.day)
  if (count < 0) return null
  if (count < 2) return { kind: count === 0 ? 'today' : 'tomorrow' }
  return { kind: 'days', count }
}

/** The same moment on the reader's wall, or null when their clock shows the same. */
export function otherClock(
  next: Pick<NextDate, 'starts_at' | 'day' | 'time'>,
  viewerZone: string,
): { day: string; time: string } | null {
  const there = wallClock(Date.parse(next.starts_at), viewerZone)
  return there.day === next.day && there.time === next.time ? null : there
}

/** The first day after today that falls on the same weekday. */
export const weekAfter = (day: string, today: string) =>
  addDays(day, (Math.floor(daysBetween(day, today) / 7) + 1) * 7)

/** The weeks of a month ('YYYY-MM'), Monday first; null where the week belongs to another month. */
export function monthWeeks(month: string): (string | null)[][] {
  const first = `${month}-01`
  const before = (noon(first).getUTCDay() + 6) % 7
  const weeks: (string | null)[][] = []
  for (let monday = -before; ; monday += 7) {
    const week = Array.from({ length: 7 }, (_, at) => addDays(first, monday + at))
    if (monday > 0 && !week[0]!.startsWith(month)) return weeks
    weeks.push(week.map((day) => (day.startsWith(month) ? day : null)))
  }
}

/** The zone's city as a person reads it: 'America/Mexico_City' is Mexico City. */
export const zoneCity = (zone: string) => zone.split('/').at(-1)!.replaceAll('_', ' ')

// ---------- In words ----------

/** The `i18n` of `useTranslation()`, or any instance that holds the catalogue. */
export type Words = Pick<I18n, 'language' | 't'>

/** The pieces of a day in a language; `ordinal` is for "Thursday the 14th". */
export function dayParts(day: string, language: string) {
  const parts = new Intl.DateTimeFormat(language, {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).formatToParts(noon(day))
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? ''
  const number = Number(part('day'))
  const suffix = { one: 'st', two: 'nd', few: 'rd' } as Record<string, string>
  return {
    weekday: part('weekday'),
    day: String(number),
    ordinal: `${number}${suffix[new Intl.PluralRules('en', { type: 'ordinal' }).select(number)] ?? 'th'}`,
    month: part('month'),
    year: part('year'),
  }
}

/** "19:00" or "7:00 PM", from 'HH:MM'. */
export const hourText = (time: string, language: string) =>
  language === 'en'
    ? new Intl.DateTimeFormat('en-US', {
        timeZone: 'UTC',
        hour: 'numeric',
        minute: '2-digit',
        hourCycle: 'h12',
      })
        .format(new Date(`2000-01-01T${time}:00Z`))
        // Newer engines put a narrow space before PM: the same text everywhere.
        .replace(/\s/g, ' ')
    : time

/** "jueves 7 de enero" or "Thursday, January 7"; with the year where it could be another one. */
export const dayText = (day: string, { language, t }: Words, withYear = false) =>
  t(withYear ? 'next.fullDayYear' : 'next.fullDay', dayParts(day, language))

/** "jueves 7 de enero, 19:00" or "Thursday, January 7, 7:00 PM": the one way to say a date. */
export const whenText = ({ day, time }: { day: string; time: string }, words: Words) =>
  `${dayText(day, words)}, ${hourText(time, words.language)}`

/** The reader's own clock beside the session's: "viernes 8, 03:00", or the hour when only that differs. */
export function otherClockText(
  other: { day: string; time: string },
  sessionDay: string,
  { language }: Pick<Words, 'language'>,
) {
  const hour = hourText(other.time, language)
  if (other.day === sessionDay) return hour
  const { weekday, day } = dayParts(other.day, language)
  return `${weekday} ${day}, ${hour}`
}
