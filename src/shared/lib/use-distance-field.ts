import { useTranslation } from 'react-i18next'
import { feetAround } from './distance-input'
import { useDistanceFormat } from './use-distance'

/** What a field for a distance needs: its label with the unit and why a value is refused. */
export function useDistanceField() {
  const { t, i18n } = useTranslation()
  const { unit, format } = useDistanceFormat()
  return {
    unit,
    format,
    separator: i18n.language.toLowerCase().startsWith('en') ? '.' : ',',
    label: (name: string) => t('distance.label', { name, unit: t(`distance.short.${unit}`) }),
    notWhole: (value: number) => {
      const [low, high] = feetAround(value, unit)
      return t('distance.notWhole', { low: format(low), high: format(high) })
    },
  }
}
