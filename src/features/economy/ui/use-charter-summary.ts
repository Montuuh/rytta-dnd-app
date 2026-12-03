import { useTranslation } from 'react-i18next'
import type { CharterSummary } from '../domain/curves'
import { formatNumber } from './format'

/** The words of the charter: "Standard wealth, low magic, prices ×1.2". */
export function useCharterSummary() {
  const { t, i18n } = useTranslation()
  const number = (value: number) => formatNumber(value, i18n.language)
  return (summary: CharterSummary) => {
    const wealth =
      summary.wealth === 'custom'
        ? t('economy.charter.wealth.custom', { factor: number(summary.wealthFactor) })
        : t(`economy.charter.wealth.${summary.wealth}`)
    const magic =
      summary.magic === 'custom'
        ? t('economy.charter.magic.custom', { factor: number(summary.magicFactor) })
        : t(`economy.charter.magic.${summary.magic}`)
    return t('economy.charter.line', { wealth, magic, index: number(summary.priceIndex) })
  }
}
