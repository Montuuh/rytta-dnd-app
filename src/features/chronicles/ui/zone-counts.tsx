import { useTranslation } from 'react-i18next'
import type { ZoneCount } from './thread-context'
import { zoneCountWords } from './thread-words'

/** What a zone holds under its name; a count never breaks across lines. */
export function ZoneCounts({ count }: { count: ZoneCount }) {
  const { t } = useTranslation()
  return (
    <span className="thr-zone-card-counts">
      {zoneCountWords(t, count).map((part, i) => (
        <span key={i}>
          {i > 0 && ', '}
          <span className="thr-zone-card-count">{part}</span>
        </span>
      ))}
    </span>
  )
}
