import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { MarketEvent } from '../../domain/market-schema'
import type { Snapshot } from '../../domain/snapshot'
import { useMarketText } from './use-market-text'

/**
 * One event as a ledger slip: the name on the left and the signed percent on the right as a
 * tabular figure, then what it covers in words, what Players are told, and (while active) the one
 * way to end it. The perforated edge carries the tone; the signed percent says it in words too.
 */
export function EventRow({
  event,
  snapshot,
  onEnd,
}: {
  event: MarketEvent
  snapshot: Pick<Snapshot, 'shops'>
  onEnd?: (event: MarketEvent) => void
}) {
  const { t } = useTranslation()
  const text = useMarketText()
  const active = event.status === 'active'
  return (
    <li className="mk-event" data-tone={event.percent > 0 ? 'dearer' : 'cheaper'}>
      <div className="mk-event-head">
        <p className="mk-event-name user-copy">{event.name}</p>
        <p className="mk-event-percent tabular">{text.percent(event.percent)}</p>
      </div>
      <p className="mk-quiet">{text.scope(event, snapshot)}</p>
      <p className="mk-quiet user-copy">
        {event.player_line
          ? t('market.row.players', { line: event.player_line })
          : t('market.row.silent')}
      </p>
      <p className="mk-quiet">
        {active || !event.ended_at
          ? t('market.row.since', { date: text.date(event.started_at) })
          : t('market.row.until', {
              from: text.date(event.started_at),
              to: text.date(event.ended_at),
            })}
      </p>
      {active && onEnd && (
        <Button
          variant="subtle"
          color="gray"
          className="mk-event-end"
          aria-label={t('market.row.endNamed', { name: event.name })}
          onClick={() => onEnd(event)}
        >
          {t('market.row.end')}
        </Button>
      )}
    </li>
  )
}
