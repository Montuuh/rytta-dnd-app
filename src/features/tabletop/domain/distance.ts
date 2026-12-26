import { defaultDistanceUnit, fromFeet, type DistanceUnit } from '@/shared/lib/distance'
import { feetPerSquare } from './geometry'

// The scene stores squares and feet (ADR 032); the unit the reader chose only changes how they are
// written and typed. These are the only places where the two meet.

export const feetOfSquares = (squares: number) => squares * feetPerSquare
export const squaresOfFeet = (feet: number) => Math.round(feet / feetPerSquare)

/** Whole squares, at least one: what an area's size and width are stored as. */
export const snapFeet = (feet: number) =>
  Math.round(feet / feetPerSquare) * feetPerSquare || feetPerSquare

/**
 * The ruler writes the chosen unit first and squares second; when squares are the choice they come
 * first and the language's own unit (metres in Spanish, feet in English) second.
 */
export function rulerUnits(unit: DistanceUnit, language: string): [DistanceUnit, DistanceUnit] {
  return unit === 'sq' ? ['sq', defaultDistanceUnit(language)] : [unit, 'sq']
}

/** The numbers a distance field shows and takes, in the reader's unit, for limits kept in feet. */
export function dialLimits(unit: DistanceUnit, minFeet: number, maxFeet: number) {
  return { min: fromFeet(minFeet, unit), max: fromFeet(maxFeet, unit) }
}
