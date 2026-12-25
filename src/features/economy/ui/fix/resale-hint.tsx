import { useMemo } from 'react'
import { Scale, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTreasuryAnalysis } from '../../api'
import { readResale } from '../../domain/marks'
import { useTreasury } from '@/shared/ui/treasury-context'
import { useFixText } from './use-fix-text'
import './fix.css'

/**
 * RYT-209: under the resale slider, where buying here and selling back starts to pay (M1), read
 * live against the slider's value. Quiet while the value is safe; names who gains and how much
 * once it is not. Nothing is drawn when no one can profit at any resale.
 */
export function ResaleHint({ shopId, value }: { shopId: string; value: number }) {
  const treasury = useTreasury()
  const { query } = useTreasuryAnalysis(treasury?.campaignId ?? '', !!treasury)
  const { t } = useTranslation()
  const words = useFixText()
  const reading = useMemo(
    () => (query.data ? readResale(query.data, shopId, value) : null),
    [query.data, shopId, value],
  )
  if (!reading || reading.limit >= 100) return null
  const over = reading.profit
  const Icon = over ? TriangleAlert : Scale
  return (
    <p className="fx-hint" data-tone={over ? 'warn' : 'muted'}>
      <Icon size={16} aria-hidden="true" />
      {/* Announced only when the slider crosses the limit, not at every step. */}
      <span role="status" className="visually-hidden">
        {over
          ? t('fix.resale.overLive', { character: over.character, limit: reading.limit })
          : t('fix.resale.safeLive')}
      </span>
      <span className="user-copy">
        {over
          ? t('fix.resale.over', {
              character: over.character,
              profitGp: words.gp(over.gp),
              limit: reading.limit,
            })
          : t('fix.resale.safe', {
              limit: reading.limit,
              character: reading.binding?.character ?? '',
              modifier: words.signed(reading.binding?.modifier ?? 0),
            })}
      </span>
    </p>
  )
}

/**
 * Under a character's modifier slider: whether the value on the slider, with the shop's resale,
 * lets that character gain by buying and selling back.
 */
export function ModifierHint({
  shopId,
  characterId,
  percent,
}: {
  shopId: string
  characterId: string
  percent: number
}) {
  const treasury = useTreasury()
  const { query } = useTreasuryAnalysis(treasury?.campaignId ?? '', !!treasury)
  const { t } = useTranslation()
  const words = useFixText()
  const shop = query.data?.shops.find((entry) => entry.id === shopId)
  const reading = useMemo(
    () =>
      query.data && shop
        ? readResale(query.data, shopId, shop.resale_percent, { characterId, percent, only: true })
        : null,
    [query.data, shop, shopId, characterId, percent],
  )
  const profit = shop && reading?.profit
  const text = profit
    ? t('fix.modifier.over', {
        resale: shop.resale_percent,
        profitGp: words.gp(profit.gp),
        min: words.signed(shop.resale_percent - 100),
      })
    : ''
  // The status region stays mounted (empty while safe), so a screen reader announces the text
  // when it appears; a region inserted already filled is often missed.
  return (
    <>
      {/* State only (no amounts), so a slider step inside "over" is not announced again. */}
      <span role="status" className="visually-hidden">
        {profit ? t('fix.modifier.overLive') : ''}
      </span>
      {profit && (
        <p className="fx-hint" data-tone="warn">
          <TriangleAlert size={16} aria-hidden="true" />
          <span className="user-copy">{text}</span>
        </p>
      )}
    </>
  )
}
