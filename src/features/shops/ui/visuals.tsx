import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatGp } from '@/shared/lib/money'
import './visuals.css'

/** Gold to the copper, in the figures of a ledger; the text always names the unit. */
export function GoldAmount({ value, size = 'md' }: { value: number; size?: 'sm' | 'md' | 'lg' }) {
  const { t, i18n } = useTranslation()
  return (
    <span className={`gold-amount gold-amount-${size}`}>
      {t('gold.amount', { value: formatGp(value, i18n.language) })}
    </span>
  )
}

/** A quiet empty shelf: an icon and one sentence saying what is (not) here and why. */
export function EmptyNote({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <p className="shop-empty">
      <Icon size={22} aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}
