import { useEffect } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { campaignPainting } from '@/features/campaigns'
import { artUrl } from '@/shared/ui/art-url'
import { useChronicleAccess } from '../api'
import { chroniclesPath } from '../domain/episode-route'
import { useLastSummary } from '../summary-api'
import { rememberLastTime } from './last-time-memory'
import { PictureImage } from './picture-thumb'

/** The last summary in one line, which opens Crónicas; with it off, the page that reads it (T3). */
export function LastTimeCard() {
  const { t } = useTranslation()
  const { campaign, open } = useChronicleAccess()
  const { data: last } = useLastSummary()
  const seen = last === undefined ? null : last ? 'card' : 'none'
  useEffect(() => {
    if (seen) rememberLastTime(campaign.id, seen)
  }, [campaign.id, seen])
  if (!last) return null
  const title = last.title.trim()
  const which =
    last.episode === null
      ? t('cover.lastTime')
      : t(title ? 'cover.card.named' : 'cover.card.untitled', { number: last.episode, title })
  const cover = last.cover && !last.cover.removed_at ? last.cover : null
  return (
    <Link
      className="last-time-card"
      to={open ? chroniclesPath(campaign.id) : `/campaign/${campaign.id}/session`}
      aria-label={`${which}. ${last.summary}`}
    >
      <span className="last-time-art" aria-hidden="true">
        {cover ? (
          <PictureImage path={cover.thumb_path} alt="" eager />
        ) : (
          <img src={artUrl(`covers/${campaignPainting(campaign)}`)} alt="" decoding="async" />
        )}
      </span>
      <span className="last-time-words">
        <i>{t('cover.lastTime')}</i>
        <span className="user-copy">{last.summary}</span>
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </Link>
  )
}
