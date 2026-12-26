import type { NextDate } from './next-session'

/** RYT-263 (F10): the session as an entry for the person's own calendar. */
export type CalendarEntry = {
  campaign: string
  date: Pick<
    NextDate,
    'id' | 'revision' | 'updated_at' | 'starts_at' | 'time_zone' | 'day' | 'place' | 'note'
  >
}

const lengthMs = 4 * 60 * 60_000

/** An instant as calendars write it: 20270107T180000Z. */
const stamp = (at: number) =>
  new Date(at)
    .toISOString()
    .replace(/\.\d+Z$/, 'Z')
    .replace(/[-:]/g, '')

const span = ({ starts_at }: Pick<NextDate, 'starts_at'>) => {
  const start = Date.parse(starts_at)
  return { start: stamp(start), end: stamp(start + lengthMs) }
}

/** A text value (RFC 5545, 3.3.11): a line break can never start a property of its own. */
const text = (value: string) =>
  value
    .replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, '\n')
    .replace(/[\\;,]/g, '\\$&')
    .replace(/\n/g, '\\n')
    .replace(/\p{Cc}/gu, '')

/** At most 75 octets a line, the next ones after a space, without cutting a character. */
function fold(line: string) {
  const bytes = new TextEncoder()
  const lines: string[] = []
  let current = ''
  let size = 0
  for (const character of line) {
    const width = bytes.encode(character).length
    if (size + width > 75) {
      lines.push(current)
      current = ' '
      size = 1
    }
    current += character
    size += width
  }
  return [...lines, current].join('\r\n')
}

/** The .ics file. The id survives a move, so a second file names the same event. */
export function buildIcs({ campaign, date }: CalendarEntry): string {
  const { start, end } = span(date)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Rytta//Next session//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${date.id}@rytta.app`,
    `SEQUENCE:${date.revision}`,
    `DTSTAMP:${stamp(Date.parse(date.updated_at))}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${text(campaign.trim())}`,
    ...(date.place.trim() ? [`LOCATION:${text(date.place.trim())}`] : []),
    ...(date.note.trim() ? [`DESCRIPTION:${text(date.note.trim())}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return lines.map((line) => `${fold(line)}\r\n`).join('')
}

export const icsFileName = ({ day }: Pick<NextDate, 'day'>) => `rytta-${day}.ics`

/** Google Calendar's form with the entry written. Nothing is sent until the person opens it. */
export function googleCalendarUrl({ campaign, date }: CalendarEntry): string {
  const { start, end } = span(date)
  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: campaign.trim(),
    dates: `${start}/${end}`,
    ctz: date.time_zone,
  })
  if (date.place.trim()) query.set('location', date.place.trim())
  if (date.note.trim()) query.set('details', date.note.trim())
  return `https://calendar.google.com/calendar/render?${query}`
}
