import { useRef, useState } from 'react'
import { Alert, Button } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Plus, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { economySnapshotQuery } from '../../api'
import { activeEvents, endedEvents } from '../../domain/market'
import type { MarketEvent } from '../../domain/market-schema'
import { EndEventDialog } from './end-event-dialog'
import { EventRow } from './event-row'
import { NewEventSheet } from './new-event-sheet'
import './market.css'

/**
 * RYT-212: the Mercado section of the Treasury. The events the DM has declared, each as a ledger
 * row with its effect in words and one way to end it; "New event" opens the sheet that previews
 * every price before it starts. Ended events fold away under the list. Reads the Treasury snapshot
 * the panel already holds, so it adds no request of its own.
 */
export function MarketSection({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const query = useQuery({ ...economySnapshotQuery(state.user?.id ?? '', campaignId) })
  const [creating, setCreating] = useState(false)
  const [ending, setEnding] = useState<MarketEvent | null>(null)
  const [showEnded, setShowEnded] = useState(false)
  const newTrigger = useRef<HTMLButtonElement | null>(null)

  const head = (
    <h3 id="mk-title" tabIndex={-1} className="tr-h mk-title">
      {t('market.title')}
    </h3>
  )

  if (query.isPending)
    return (
      <section aria-labelledby="mk-title" className="mk-section" aria-busy="true">
        {head}
        <div role="status" className="mk-loading">
          <span className="visually-hidden">{t('market.loading')}</span>
          <Skeleton className="tw:h-16 tw:w-full" />
          <Skeleton className="tw:h-16 tw:w-full" />
        </div>
      </section>
    )

  if (!query.data)
    return (
      <section aria-labelledby="mk-title" className="mk-section">
        {head}
        <Alert color="red" role="alert" icon={<TriangleAlert size={18} aria-hidden="true" />}>
          <p>{t(query.error?.message === 'forbidden' ? 'market.forbidden' : 'market.error')}</p>
          {query.error?.message !== 'forbidden' && (
            <Button variant="default" mt="sm" onClick={() => void query.refetch()}>
              {t('common.retry')}
            </Button>
          )}
        </Alert>
      </section>
    )

  const snapshot = query.data
  const active = activeEvents(snapshot)
  const ended = endedEvents(snapshot)

  return (
    <section aria-labelledby="mk-title" className="mk-section">
      <div className="mk-head">
        {head}
        <Button
          ref={newTrigger}
          variant="default"
          leftSection={<Plus size={16} aria-hidden="true" />}
          onClick={() => setCreating(true)}
        >
          {t('market.new')}
        </Button>
      </div>

      {active.length === 0 ? (
        <div className="mk-none">
          <p className="mk-none-title">{t('market.empty.title')}</p>
        </div>
      ) : (
        <ul className="mk-events" aria-label={t('market.active.list')}>
          {active.map((event) => (
            <EventRow key={event.id} event={event} snapshot={snapshot} onEnd={setEnding} />
          ))}
        </ul>
      )}

      {ended.length > 0 && (
        <div className="mk-ended">
          <Button
            variant="subtle"
            color="gray"
            className="mk-ended-toggle"
            aria-expanded={showEnded}
            aria-controls="mk-ended-list"
            rightSection={
              <ChevronDown
                size={16}
                aria-hidden="true"
                className="mk-chevron"
                data-open={showEnded}
              />
            }
            onClick={() => setShowEnded((open) => !open)}
          >
            {t('market.ended.toggle', { count: ended.length })}
          </Button>
          {showEnded && (
            <ul id="mk-ended-list" className="mk-events" aria-label={t('market.ended.list')}>
              {ended.map((event) => (
                <EventRow key={event.id} event={event} snapshot={snapshot} />
              ))}
            </ul>
          )}
        </div>
      )}

      <NewEventSheet
        campaignId={campaignId}
        snapshot={snapshot}
        opened={creating}
        onClose={() => {
          setCreating(false)
          // A sheet closed before its trap took focus can still pull it in late; hold the return
          // until it has gone.
          focusWhenReady(() => newTrigger.current, {
            leaving: '.mk-drawer',
          })
        }}
      />
      <EndEventDialog
        campaignId={campaignId}
        event={ending}
        snapshot={snapshot}
        onClose={() => setEnding(null)}
        onDone={() => focusWhenReady('#mk-title', { from: document.activeElement })}
      />
    </section>
  )
}
