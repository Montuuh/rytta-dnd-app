import { Text } from '@mantine/core'
import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Plot } from '../domain/threads'
import { useMapView } from './thread-context'

/**
 * H2 A: the open plots as a list beside the map (a column on the tablet, a sheet on the phone).
 * Picking one rings its people on the map and opens it.
 */
export function PlotList({
  plots,
  active,
  onPick,
}: {
  plots: Plot[]
  active: string | null
  onPick: (plot: Plot) => void
}) {
  const { t } = useTranslation()
  const view = useMapView()
  if (plots.length === 0)
    return (
      <Text c="dimmed" size="sm">
        {t('threads.plots.empty')}
      </Text>
    )
  return (
    <ul className="thr-plots">
      {plots.map((plot) => {
        const names = plot.people.flatMap((id) => view.people.get(id)?.name ?? [])
        const closed = plot.closed_episode !== null && plot.closed_episode <= view.episode
        const shown = names.slice(0, 3).join(', ')
        return (
          <li key={plot.id}>
            <button
              type="button"
              className="thr-plot-row"
              aria-current={active === plot.id || undefined}
              data-closed={closed || undefined}
              onClick={() => onPick(plot)}
            >
              <span className="thr-plot-row-body user-copy">
                {plot.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
                {plot.body}
              </span>
              <span className="thr-plot-row-ep">
                {t('chronicles.ep', { number: plot.from_episode })}
              </span>
              <span className="thr-plot-row-who user-copy">
                {closed
                  ? t('threads.plot.closedAt', { number: plot.closed_episode })
                  : names.length === 0
                    ? t('threads.plot.nobody')
                    : names.length > 3
                      ? t('threads.plot.whoMore', { names: shown, count: names.length - 3 })
                      : shown}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
