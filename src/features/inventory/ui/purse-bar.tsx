import { useTranslation } from 'react-i18next'
import { formatGp } from '@/shared/lib/money'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'

/**
 * RYT-125: how much gold the character holds, beside their name. Reads the same purse the shops show
 * (`gold` is the character's resources); a character whose purse cannot be read shows nothing rather
 * than a made-up zero.
 */
export function PurseBar({ name, gold }: { name: string; gold: number | null }) {
  const { t, i18n } = useTranslation()
  if (gold === null) return null
  return (
    <span className="inventory-purse" role="group" aria-label={t('inventory.purse', { name })}>
      <CoinsGlyph size={22} aria-hidden="true" />
      <span>{t('gold.amount', { value: formatGp(gold, i18n.language) })}</span>
    </span>
  )
}
