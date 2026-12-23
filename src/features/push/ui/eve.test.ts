import { describe, expect, it } from 'vitest'
import { eveReminder } from './eve'

const eve = (startsAt: string, timeZone: string, daySetAt = '2026-01-01T00:00:00Z') => {
  const at = eveReminder({ startsAt, timeZone, daySetAt })
  return at === null ? null : new Date(at).toISOString()
}

describe('eveReminder', () => {
  it('is 18:00 of the day before, where it is played', () => {
    expect(eve('2027-01-07T18:00:00Z', 'Europe/Madrid')).toBe('2027-01-06T17:00:00.000Z')
    // Already Friday in Madrid, still Thursday in Bogota.
    expect(eve('2027-01-08T00:30:00Z', 'America/Bogota')).toBe('2027-01-06T23:00:00.000Z')
  })
  it('keeps the hour of the wall across a change of clocks', () => {
    // The clocks change on the night between the eve and the game.
    expect(eve('2027-03-28T17:00:00Z', 'Europe/Madrid')).toBe('2027-03-27T17:00:00.000Z')
    expect(eve('2027-10-31T18:00:00Z', 'Europe/Madrid')).toBe('2027-10-30T16:00:00.000Z')
  })
  it('never comes for a day set less than six hours before it', () => {
    const start = '2027-01-07T18:00:00Z'
    expect(eve(start, 'Europe/Madrid', '2027-01-06T11:00:00Z')).not.toBeNull()
    expect(eve(start, 'Europe/Madrid', '2027-01-06T11:00:01Z')).toBeNull()
  })
  it('promises nothing in a zone or a date it cannot read', () => {
    expect(eve('2027-01-07T18:00:00Z', 'Atlantis/Reef')).toBeNull()
    expect(eve('soon', 'Europe/Madrid')).toBeNull()
  })
})
