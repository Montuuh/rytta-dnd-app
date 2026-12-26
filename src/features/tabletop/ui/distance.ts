import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { distanceStep, fromFeet, toFeet } from '@/shared/lib/distance'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import { dialLimits, feetOfSquares, rulerUnits } from '../domain/distance'
import type { measurePath } from '../domain/geometry'

type Route = ReturnType<typeof measurePath>

/** How a measured route reads in the reader's unit: the chosen one first, squares second. */
export function useRouteText() {
  const { t, i18n } = useTranslation()
  const { unit, format, value } = useDistanceFormat()
  const [first, second] = rulerUnits(unit, i18n.language)
  return useCallback(
    (route: Route) => {
      const primary = format(route.feet, first)
      const other = format(route.feet, second)
      const parts = route.segments.map((squares) => value(feetOfSquares(squares), first))
      return {
        primary,
        secondary: other,
        /** Each leg and the total in the second unit, when the route bends. */
        detail:
          route.segments.length > 1
            ? t('tabletop.measure.legs', {
                legs: t(`distance.${first}`, {
                  count: fromFeet(route.feet, first),
                  value: parts.join(' + '),
                }),
                total: other,
              })
            : other,
        spoken: t('tabletop.measure.announce', { first: primary, second: other }),
      }
    },
    [first, second, format, value, t],
  )
}

/**
 * What a distance field shows and takes. Values are kept in feet; the dial works in the reader's
 * unit, one square a step, and hands feet back.
 */
export function useDistanceDial() {
  const { t } = useTranslation()
  const { unit } = useDistanceFormat()
  const dial = useCallback(
    (feet: number, limits: { min: number; max: number }, onFeet: (feet: number) => void) => ({
      value: fromFeet(feet, unit),
      ...dialLimits(unit, limits.min, limits.max),
      step: distanceStep(unit),
      decimals: unit === 'm',
      // A typed "7," is not a number yet: the field keeps it until Enter or the end of the edit.
      commitOnBlur: true,
      onChange: (shown: number | string) => {
        if (typeof shown === 'number') onFeet(toFeet(shown, unit))
      },
    }),
    [unit],
  )
  return { dial, unitName: t(`distance.unit.${unit}`) }
}
