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
      const typed = t(`distance.${unit}`, {
        count: value,
        value: value.toLocaleString(i18n.language, { maximumFractionDigits: 1 }),
      })
      // It names what was typed: the field may already show the value it still has.
      return t('distance.notWhole', { value: typed, low: format(low), high: format(high) })
    },
  }
}
