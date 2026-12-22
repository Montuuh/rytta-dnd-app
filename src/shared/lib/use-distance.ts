import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDistanceValue, fromFeet, useDistanceUnit, type DistanceUnit } from './distance'

/** Writes feet in the reader's unit: "9 m", "30 pies", "6 casillas". `in` asks for another unit. */
export function useDistanceFormat() {
  const { t, i18n } = useTranslation()
  const unit = useDistanceUnit(i18n.language)
  const value = useCallback(
    (feet: number, to: DistanceUnit = unit) => formatDistanceValue(feet, to, i18n.language),
    [unit, i18n.language],
  )
  const format = useCallback(
    (feet: number, to: DistanceUnit = unit) =>
      t(`distance.${to}`, { count: Math.abs(fromFeet(feet, to)), value: value(feet, to) }),
    [t, unit, value],
  )
  /** A weapon's "150/600", stored in feet: "45/180 m". Anything else comes back as written. */
  const range = useCallback(
    (stored: string) => {
      const pair = /^(\d{1,4})\/(\d{1,4})$/.exec(stored)
      if (!pair) return stored
      const [near, far] = [Number(pair[1]), Number(pair[2])]
      return t(`distance.${unit}`, {
        count: fromFeet(far, unit),
        value: `${value(near)}/${value(far)}`,
      })
    },
    [t, unit, value],
  )
  return { unit, value, format, range }
}
