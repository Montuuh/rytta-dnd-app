import { fromFeet, toFeet, type DistanceUnit } from './distance'

// Typed distances: read in the reader's unit and kept only when they are whole feet, the only
// thing stored. 9 m is 30 ft; 10 m is 33.33 ft and is refused, never rounded.

/** The feet a typed value stands for, or `null` when they are not whole. */
export const wholeFeet = (value: number, unit: DistanceUnit): number | null => {
  const feet = toFeet(value, unit)
  return Math.abs(fromFeet(feet, unit) - value) < 1e-9 ? feet : null
}

/** The whole feet just under and over a value that is not one. */
export const feetAround = (value: number, unit: DistanceUnit): [number, number] => {
  const near = toFeet(value, unit)
  return fromFeet(near, unit) > value ? [near - 1, near] : [near, near + 1]
}

/** Text for a field: no thousands marks, so what it shows can be read back. */
export const typedDistance = (feet: number, unit: DistanceUnit, separator: string) =>
  String(fromFeet(feet, unit)).replace('.', separator)

export type RangeReading =
  | { kind: 'empty' }
  | { kind: 'range'; stored: string }
  /** Not "normal/long". */
  | { kind: 'shape' }
  /** One of the two is not a whole number of feet. */
  | { kind: 'partial'; value: number }

/** A weapon's range typed in the reader's unit ("45/180"), as it is stored in feet ("150/600"). */
export function readRange(text: string, unit: DistanceUnit): RangeReading {
  const compact = text.replace(/\s/g, '')
  if (!compact) return { kind: 'empty' }
  const pair = /^(\d{1,4}(?:[.,]\d)?)\/(\d{1,4}(?:[.,]\d)?)$/.exec(compact)
  if (!pair) return { kind: 'shape' }
  const feet: number[] = []
  for (const part of [pair[1]!, pair[2]!]) {
    const value = Number(part.replace(',', '.'))
    const whole = wholeFeet(value, unit)
    if (whole === null) return { kind: 'partial', value }
    if (whole > 9999) return { kind: 'shape' }
    feet.push(whole)
  }
  return { kind: 'range', stored: feet.join('/') }
}

/** A stored range as field text in the reader's unit; anything else comes back as written. */
export function typedRange(stored: string, unit: DistanceUnit, separator: string) {
  const pair = /^(\d{1,4})\/(\d{1,4})$/.exec(stored)
  if (!pair) return stored
  return [pair[1], pair[2]].map((feet) => typedDistance(Number(feet), unit, separator)).join('/')
}
