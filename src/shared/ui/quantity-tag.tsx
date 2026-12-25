import { useTranslation } from 'react-i18next'
import './quantity-tag.css'

/** How many there are, on a metal tag with its hole. The owner places it; one is never tagged. */
export function QuantityTag({ value, className }: { value: number; className?: string }) {
  const { t } = useTranslation()
  if (value <= 1) return null
  return (
    <span className={className ? `quantity-tag ${className}` : 'quantity-tag'}>
      <span className="visually-hidden">{t('design.quantity')} </span>
      {value}
    </span>
  )
}
