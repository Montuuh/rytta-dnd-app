import { useTranslation } from 'react-i18next'
import { useNewsSummaries } from '../api'
import { hubCount } from '../domain/text'
import './news.css'

/**
 * N11: under a campaign's name in "Mis campañas", a dot and "3 novedades" when something reached
 * the Player there. One summary call serves every card (the counts of all the caller's tables);
 * campaigns where the caller is the DM never get one.
 */
export function HubNewsMark({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation()
  const summaries = useNewsSummaries()
  const unseen = summaries.data?.find((entry) => entry.campaign_id === campaignId)?.unseen ?? 0
  const text = hubCount(unseen)
  if (!text) return null
  return (
    <span className="nw-hub-mark" data-news-hub="">
      <span className="nw-hub-dot" aria-hidden="true" />
      {t(text.key, text.params)}
    </span>
  )
}
