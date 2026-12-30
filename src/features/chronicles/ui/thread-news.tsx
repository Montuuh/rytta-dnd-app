import { VisuallyHidden } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { News } from '../domain/around'
import { useMapView } from './thread-context'

const parts = ['threads', 'people', 'plots'] as const

/**
 * RYT-274, H3 A: what the episode being read brought to the map. Pressing a part leaves only that
 * in sight; pressing it again brings everything back. An episode without news shows no line.
 */
export function NewsLine({
  episode,
  news,
  only,
  onOnly,
}: {
  episode: number
  news: News
  only: keyof News | null
  onOnly: (part: keyof News | null) => void
}) {
  const { t } = useTranslation()
  const { phone } = useMapView()
  const shown = parts.filter((part) => news[part].size > 0)
  if (shown.length === 0) return null
  return (
    <div className="thr-news" role="group" aria-labelledby="thr-news-title">
      <span id="thr-news-title" className="thr-news-title">
        {/* The phone's stepper names the episode right above. */}
        {phone ? (
          <>
            <span aria-hidden="true">{t('threads.news.short')}</span>
            <VisuallyHidden>{t('threads.news.title', { number: episode })}</VisuallyHidden>
          </>
        ) : (
          t('threads.news.title', { number: episode })
        )}
      </span>
      {shown.map((part) => (
        <button
          key={part}
          type="button"
          className="thr-news-part"
          aria-label={
            phone && part === 'plots'
              ? t('threads.news.plots', { count: news.plots.size })
              : undefined
          }
          aria-pressed={only === part}
          onClick={() => onOnly(only === part ? null : part)}
        >
          {phone && part === 'plots'
            ? t('threads.news.plotsShort', { count: news.plots.size })
            : t(`threads.news.${part}`, { count: news[part].size })}
        </button>
      ))}
    </div>
  )
}
