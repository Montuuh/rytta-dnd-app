import { describe, expect, it } from 'vitest'
import { buildIcs, googleCalendarUrl, icsFileName, type CalendarEntry } from './calendar'
import { nextDate } from './state.fixture'

const entry = (
  date: Partial<CalendarEntry['date']> = {},
  campaign = 'La Puerta de Sal',
): CalendarEntry => ({ campaign, date: nextDate(date) })
/** The file as a calendar reads it: folded lines joined again. */
const lines = (file: string) => file.replace(/\r\n /g, '').split('\r\n')
const line = (file: string, name: string) => lines(file).find((row) => row.startsWith(`${name}:`))

describe('buildIcs', () => {
  it('writes the whole file', () => {
    expect(buildIcs(entry({ note: 'Traed dados' }))).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Rytta//Next session//EN',
        'CALSCALE:GREGORIAN',
        'BEGIN:VEVENT',
        'UID:d0000000-0000-4000-8000-000000000001@rytta.app',
        'SEQUENCE:3',
        'DTSTAMP:20261221T100000Z',
        'DTSTART:20270107T180000Z',
        'DTEND:20270107T220000Z',
        'SUMMARY:La Puerta de Sal',
        'LOCATION:Casa de Olga',
        'DESCRIPTION:Traed dados',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    )
    expect(icsFileName(nextDate())).toBe('rytta-2027-01-07.ics')
  })

  it('leaves out an empty place and note', () => {
    expect(buildIcs(entry({ place: ' ', note: '' }))).not.toMatch(/LOCATION|DESCRIPTION/)
  })

  it.each([
    ['a comma and a semicolon', 'Pan, vino; queso', 'Pan\\, vino\\; queso'],
    ['a backslash', 'C:\\dados', 'C:\\\\dados'],
    ['line breaks', 'Uno\r\nDos\nTres\rCuatro', 'Uno\\nDos\\nTres\\nCuatro'],
    ['other controls', 'Do\x00s\x07', 'Dos'],
    ['an emoji', 'Dados 🎲', 'Dados 🎲'],
  ])('escapes %s', (_name, note, written) => {
    expect(line(buildIcs(entry({ note })), 'DESCRIPTION')).toBe(`DESCRIPTION:${written}`)
  })

  it('folds a note of 300 characters by octets, without cutting one', () => {
    const note = 'ñ🎲a'.repeat(100)
    const file = buildIcs(entry({ note }))
    for (const row of file.split('\r\n'))
      expect(new TextEncoder().encode(row).length).toBeLessThanOrEqual(75)
    expect(line(file, 'DESCRIPTION')).toBe(`DESCRIPTION:${note}`)
  })

  it('a text never becomes a property of its own', () => {
    const attack = 'x\r\nATTENDEE:mailto:sael@example.com'
    const file = buildIcs(entry({ place: attack, note: attack }, attack))
    expect(lines(file).filter((row) => row.startsWith('ATTENDEE'))).toEqual([])
    expect(lines(file)).toHaveLength(16)
  })

  it('a move names the same event with a later sequence', () => {
    const before = buildIcs(entry())
    const after = buildIcs(entry({ revision: 4, starts_at: '2027-01-09T18:00:00+00:00' }))
    expect(line(after, 'UID')).toBe(line(before, 'UID'))
    expect(line(after, 'SEQUENCE')).toBe('SEQUENCE:4')
    expect(line(after, 'DTSTART')).toBe('DTSTART:20270109T180000Z')
  })
})

describe('googleCalendarUrl', () => {
  it('writes the entry in the address', () => {
    const url = new URL(googleCalendarUrl(entry({ note: 'Pan & vino #2' })))
    expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: 'TEMPLATE',
      text: 'La Puerta de Sal',
      dates: '20270107T180000Z/20270107T220000Z',
      ctz: 'Europe/Madrid',
      location: 'Casa de Olga',
      details: 'Pan & vino #2',
    })
  })
  it('leaves out an empty place and note', () => {
    const url = new URL(googleCalendarUrl(entry({ place: '', note: ' ' })))
    expect([...url.searchParams.keys()]).toEqual(['action', 'text', 'dates', 'ctz'])
  })
})
