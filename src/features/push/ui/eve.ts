const hour = 60 * 60 * 1000

/** What `zone` shows at a moment, written as if it were UTC, so two walls can be subtracted. */
function wall(at: number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(at)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((one) => one.type === type)?.value)
  return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'))
}

/**
 * When the reminder of the eve leaves: 18:00 of the day before, where it is played. Null when it
 * never will: the server sends none for a day set less than six hours before it, and none is
 * promised in a zone this browser cannot read. The same rule as `private.push_reminders()`.
 */
export function eveReminder(date: {
  startsAt: string
  timeZone: string
  daySetAt: string
}): number | null {
  try {
    const shown = new Date(wall(Date.parse(date.startsAt), date.timeZone))
    const wanted = Date.UTC(shown.getUTCFullYear(), shown.getUTCMonth(), shown.getUTCDate() - 1, 18)
    let at = wanted
    // Twice: the clocks may change between the first guess and the moment itself.
    for (let turn = 0; turn < 2; turn++) at += wanted - wall(at, date.timeZone)
    return Date.parse(date.daySetAt) <= at - 6 * hour ? at : null
  } catch {
    return null
  }
}
