import { createInstance } from 'i18next'
import { describe, expect, it } from 'vitest'
import { en } from '@/shared/i18n/en'
import { es } from '@/shared/i18n/es'
import { nextDate } from './state.fixture'
import { whenCases } from './when.fixture'
import {
  countdown,
  dayIn,
  dayParts,
  dayText,
  daysBetween,
  hourText,
  monthWeeks,
  nextPhase,
  otherClock,
  otherClockText,
  serverClock,
  weekAfter,
  whenText,
  zoneCity,
} from './when'

const at = (iso: string) => Date.parse(iso)
const madrid = 'Europe/Madrid'

async function words(language: 'es' | 'en') {
  const instance = createInstance()
  await instance.init({
    resources: { es: { translation: es }, en: { translation: en } },
    lng: language,
    keySeparator: false,
    interpolation: { escapeValue: false },
  })
  return instance
}

describe('the day of a moment', () => {
  it.each([
    ['2027-01-07T22:59:00Z', madrid, '2027-01-07'],
    ['2027-01-07T23:01:00Z', madrid, '2027-01-08'],
    ['2027-01-07T23:01:00Z', 'America/Mexico_City', '2027-01-07'],
    ['2027-01-07T18:00:00Z', 'Pacific/Auckland', '2027-01-08'],
    ['2027-01-07T23:59:00Z', 'UTC', '2027-01-07'],
    ['2026-12-31T23:30:00Z', madrid, '2027-01-01'],
    // A zone this browser does not know reads as UTC.
    ['2027-01-07T23:30:00Z', 'Mars/Olympus', '2027-01-07'],
  ])('%s in %s is %s', (moment, zone, day) => {
    expect(dayIn(at(moment), zone)).toBe(day)
  })

  it.each([
    ['2027-01-07', '2027-01-07', 0],
    ['2026-12-31', '2027-01-01', 1],
    ['2027-03-27', '2027-03-29', 2],
    ['2027-10-30', '2027-11-01', 2],
    ['2028-02-28', '2028-03-01', 2],
    ['2027-01-07', '2027-01-05', -2],
  ])('from %s to %s there are %i days', (from, to, days) => {
    expect(daysBetween(from, to)).toBe(days)
  })
})

describe('nextPhase and countdown', () => {
  const next = nextDate()
  it.each([
    ['2026-12-22T09:00:00Z', 'ahead', { kind: 'days', count: 16 }],
    ['2027-01-05T22:59:00Z', 'ahead', { kind: 'days', count: 2 }],
    // Two minutes later it is "tomorrow", by the calendar of Madrid.
    ['2027-01-05T23:01:00Z', 'ahead', { kind: 'tomorrow' }],
    ['2027-01-06T22:59:00Z', 'ahead', { kind: 'tomorrow' }],
    ['2027-01-06T23:01:00Z', 'today', { kind: 'today' }],
    ['2027-01-07T22:59:00Z', 'today', { kind: 'today' }],
    ['2027-01-07T23:00:00Z', 'none', null],
  ] as const)('at %s: %s', (moment, phase, left) => {
    expect(nextPhase(next, at(moment))).toBe(phase)
    expect(countdown(next, at(moment))).toEqual(left)
  })

  it('goes on past midnight until it is over, and counts nothing then', () => {
    const late = nextDate({ time: '23:00', over_at: '2027-01-08T02:00:00Z' })
    expect(nextPhase(late, at('2027-01-08T00:30:00Z'))).toBe('today')
    expect(countdown(late, at('2027-01-08T00:30:00Z'))).toBeNull()
  })

  it('is today once it has started, and nothing without a date', () => {
    expect(nextPhase(nextDate({ started: true }), at('2027-01-06T20:00:00Z'))).toBe('today')
    expect(nextPhase(null, 0)).toBe('none')
  })

  it('counts calendar days across both changes of hour', () => {
    const spring = { day: '2027-03-29', time_zone: madrid }
    expect(countdown(spring, at('2027-03-27T22:30:00Z'))).toEqual({ kind: 'days', count: 2 })
    // 00:30 of the 31st in Madrid, still in summer time.
    const autumn = { day: '2027-11-01', time_zone: madrid }
    expect(countdown(autumn, at('2027-10-30T22:30:00Z'))).toEqual({ kind: 'tomorrow' })
  })
})

describe('serverClock', () => {
  it.each([
    [1_000, 1_000, 0],
    [1_000, 61_000, 60_000],
    // The minute hand of this device is older than the answer: the answer wins.
    [61_000, 1_000, 0],
  ])('read at %i, looked at %i: %i ms later', (received, looked, later) => {
    const now = '2027-01-07T18:00:00.250Z'
    expect(serverClock(now, received, looked)).toBe(at(now) + later)
  })
})

describe('otherClock', () => {
  const next = nextDate()
  it.each([
    [madrid, null],
    ['Europe/Paris', null],
    ['UTC', { day: '2027-01-07', time: '18:00' }],
    ['America/Mexico_City', { day: '2027-01-07', time: '12:00' }],
    ['Pacific/Auckland', { day: '2027-01-08', time: '07:00' }],
  ])('from %s', (zone, other) => {
    expect(otherClock(next, zone)).toEqual(other)
  })

  it('says the day only when it is another one', () => {
    const day = '2027-01-07'
    expect(otherClockText({ day: '2027-01-08', time: '03:00' }, day, { language: 'es' })).toBe(
      'viernes 8, 03:00',
    )
    expect(otherClockText({ day, time: '18:00' }, day, { language: 'en' })).toBe('6:00 PM')
  })
})

describe('weekAfter', () => {
  it.each([
    ['the same night', '2027-01-07', '2027-01-07', '2027-01-14'],
    ['after midnight', '2027-01-07', '2027-01-08', '2027-01-14'],
    ['ten days late', '2027-01-07', '2027-01-17', '2027-01-21'],
    ['on the same weekday, a week late', '2027-01-07', '2027-01-14', '2027-01-21'],
    ['across the year', '2026-12-31', '2026-12-31', '2027-01-07'],
  ])('closing %s', (_name, day, today, wanted) => {
    expect(weekAfter(day, today)).toBe(wanted)
  })
})

describe('monthWeeks', () => {
  it.each([
    ['2027-01', 5, 4, 31], // starts on Friday
    ['2027-02', 4, 0, 28], // starts on Monday and fills four weeks
    ['2027-08', 6, 6, 31], // starts on Sunday
    ['2028-02', 5, 1, 29],
  ])('%s has %i weeks and %i empty places before the first', (month, weeks, empty, days) => {
    const grid = monthWeeks(month)
    expect(grid).toHaveLength(weeks)
    expect(grid.every((week) => week.length === 7)).toBe(true)
    expect(grid[0]!.filter((day) => day === null)).toHaveLength(empty)
    expect(grid.flat().filter(Boolean)).toHaveLength(days)
    expect(grid[0]![empty]).toBe(`${month}-01`)
  })
})

describe('in words', () => {
  it.each(whenCases)('$day $time', async ({ day, time, ...said }) => {
    expect(whenText({ day, time }, await words('es'))).toBe(said.es)
    expect(whenText({ day, time }, await words('en'))).toBe(said.en)
  })

  it('adds the year, the ordinal, the hour and the city where they are asked for', async () => {
    expect(dayText('2027-01-07', await words('es'), true)).toBe('jueves 7 de enero de 2027')
    expect(dayText('2027-01-07', await words('en'), true)).toBe('Thursday, January 7, 2027')
    expect(
      ['01', '02', '03', '04', '11', '12', '13', '21', '22', '23', '31'].map(
        (day) => dayParts(`2027-01-${day}`, 'en').ordinal,
      ),
    ).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st'])
    expect(hourText('00:05', 'en')).toBe('12:05 AM')
    expect(zoneCity('America/Argentina/Buenos_Aires')).toBe('Buenos Aires')
  })
})
