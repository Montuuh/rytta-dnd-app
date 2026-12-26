import { useTranslation } from 'react-i18next'
import { formatGp } from '@/shared/lib/money'

export function useGp() {
  const { t, i18n } = useTranslation()
  return (value: number) => t('gold.amount', { value: formatGp(value, i18n.language) })
}

/** "Poción de curación ×2". */
export const withCount = (name: string, count: number) => (count > 1 ? `${name} ×${count}` : name)
