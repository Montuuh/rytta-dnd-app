import { useSyncExternalStore } from 'react'

// Distances are stored in feet. Metres and squares are presentation only and use the conversion
// of the Spanish rulebooks: 5 ft = 1.5 m = 1 square. Both are exact with one decimal for whole feet.
export type DistanceUnit = 'm' | 'ft' | 'sq'

export const FEET_PER_SQUARE = 5
const STORAGE_KEY = 'rytta.distance-unit'

const round1 = (value: number) => Math.round((value + Number.EPSILON) * 10) / 10

export const fromFeet = (feet: number, unit: DistanceUnit) =>
  unit === 'm' ? round1((feet * 3) / 10) : unit === 'sq' ? round1(feet / FEET_PER_SQUARE) : feet

/** Back to whole feet, the only thing stored. */
export const toFeet = (value: number, unit: DistanceUnit) =>
  Math.round(unit === 'm' ? (value * 10) / 3 : unit === 'sq' ? value * FEET_PER_SQUARE : value)

/** What a stepper adds: one square, in the reader's unit. */
export const distanceStep = (unit: DistanceUnit) => fromFeet(FEET_PER_SQUARE, unit)

export const defaultDistanceUnit = (language: string): DistanceUnit =>
  language.toLowerCase().startsWith('en') ? 'ft' : 'm'

export const formatDistanceValue = (feet: number, unit: DistanceUnit, language: string) =>
  fromFeet(feet, unit).toLocaleString(language, { maximumFractionDigits: 1 })

const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

// Like the weight unit, the preference belongs to the signed-in account on this device.
let owner: string | null = null
const storageKey = () => (owner ? `${STORAGE_KEY}:${owner}` : STORAGE_KEY)

/** Called when the signed-in identity changes, so the unit follows the account. */
export const setDistanceUnitOwner = (userId: string | null) => {
  if (owner === userId) return
  owner = userId
  notify()
}

const readStored = (): DistanceUnit | null => {
  try {
    const stored = window.localStorage.getItem(storageKey())
    return stored === 'm' || stored === 'ft' || stored === 'sq' ? stored : null
  } catch {
    return null
  }
}

/** Saves the unit, or forgets it (`null`) so it follows the interface language again. */
export const setDistanceUnit = (unit: DistanceUnit | null) => {
  try {
    if (unit) window.localStorage.setItem(storageKey(), unit)
    else window.localStorage.removeItem(storageKey())
  } catch {
    // The preference stays for this page only when storage is unavailable.
  }
  notify()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The unit the user chose, or `null` while it follows the interface language. */
export const useStoredDistanceUnit = (): DistanceUnit | null =>
  useSyncExternalStore(subscribe, readStored, () => null)

/** The chosen unit, or the default of the interface language when none was chosen. */
export const useDistanceUnit = (language: string): DistanceUnit =>
  useStoredDistanceUnit() ?? defaultDistanceUnit(language)
