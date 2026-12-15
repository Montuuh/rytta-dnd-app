import { useTranslation } from 'react-i18next'

/** A zone's people and plots under its name; a count never breaks across lines. */
export function ZoneCounts({ people, plots }: { people: number; plots: number }) {
  const { t } = useTranslation()
  const parts = [
    t('threads.zone.people', { count: people }),
    plots > 0 ? t('threads.zone.plots', { count: plots }) : null,
  ].filter((part): part is string => part !== null)
  return (
    <span className="thr-zone-card-counts">
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && ', '}
          <span className="thr-zone-card-count">{part}</span>
        </span>
      ))}
    </span>
  )
}
