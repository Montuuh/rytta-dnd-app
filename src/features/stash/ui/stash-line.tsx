import { useTranslation } from 'react-i18next'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { Sack } from '@/features/inventory'
import { useStash } from '../api'
import { groupLots } from '../domain/things'
import { useGp } from './format'
import './stash-line.css'

/** RYT-273 (A1): the group's stash after its characters, with what it has and its gold. */
export function StashLine({ campaignId }: { campaignId: string }) {
  const { t, i18n } = useTranslation()
  const gp = useGp()
  const { data } = useStash(campaignId)
  const kinds = data ? groupLots(data.lots, i18n.language).length : 0
  return (
    <Link to={`/campaign/${campaignId}/inventory?view=stash`} className="stash-line-link">
      <span className="stash-line-sack" aria-hidden="true">
        <Sack />
      </span>
      <span className="stash-line-words">
        <span className="stash-line-name">{t('stash.title')}</span>
        {data && (
          <span className="stash-line-note">
            {kinds > 0 ? t('stash.kinds', { count: kinds }) : t('stash.empty')}
          </span>
        )}
      </span>
      {data && <span className="stash-line-gold">{gp(data.gold)}</span>}
      <ChevronRight size={18} aria-hidden="true" className="stash-line-go" />
    </Link>
  )
}
