import { useQuery } from '@tanstack/react-query'
import { Megaphone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { shopMarketNotesQuery } from '../api'

/**
 * RYT-212: what the DM tells Players about the market of this shop ("Asedio del puerto: las armas
 * cuestan más"). One quiet line per active event, above the listings. It never carries a
 * percentage: the server sends only the line. A failed read shows nothing; prices stay readable.
 */
export function MarketNotes({ campaignId, shopId }: { campaignId: string; shopId: string }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const notes = useQuery(shopMarketNotesQuery(state.user!.id, campaignId, shopId))
  const lines = notes.data ?? []
  if (lines.length === 0) return null
  return (
    <ul className="market-notes" aria-label={t('shop.marketNotes')}>
      {lines.map((line, index) => (
        <li key={`${index}-${line}`} className="market-note">
          <Megaphone size={16} aria-hidden="true" />
          <span className="user-copy">{line}</span>
        </li>
      ))}
    </ul>
  )
}
