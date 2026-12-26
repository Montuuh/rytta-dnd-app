/**
 * How hurt somebody is, in the words of either domain: the party says healthy, wounded or critical,
 * the fight adds unhurt, bloodied and down. A band that comes without numbers ("not shared", or what
 * a Player is told of a creature) is never one of these: it stays a word and a seal.
 */
export type HealthTone = 'healthy' | 'unhurt' | 'wounded' | 'bloodied' | 'critical' | 'down'

/** The least that is drawn of what is there: one point of three hundred is still alive. */
const LEAST = 2

/**
 * The parts of the tube, in hundredths of its length. Temporary points that do not fit after the
 * hit points make the whole longer instead of vanishing, as they would beside full health.
 */
export function healthParts(current: number, max: number, temp = 0) {
  const points = Math.max(0, current)
  const extra = Math.max(0, temp)
  const whole = Math.max(1, max, points + extra)
  const share = (value: number) =>
    value === 0 ? 0 : Math.max(LEAST, Math.round((value / whole) * 1000) / 10)
  const second = share(extra)
  return {
    points: Math.min(share(points), 100 - second),
    temp: second,
    full: points > 0 && points >= max,
    empty: points === 0,
    /** How much of the tube the maximum is: the ticks measure the maximum, not the whole. */
    scale: Math.round((Math.max(1, max) / whole) * 1000) / 1000,
  }
}
