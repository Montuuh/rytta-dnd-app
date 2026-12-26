import { useEffect, useMemo, useRef } from 'react'
import { Alert, Button } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { newRequestId } from '@/shared/lib/request-id'
import { Modal } from '@/shared/ui/overlays'
import { errorCode, type MarketErrorCode } from '../../data/market-repository'
import { previewEnd } from '../../domain/market'
import type { MarketEvent } from '../../domain/market-schema'
import type { Snapshot } from '../../domain/snapshot'
import { useEndMarketEvent } from '../../market-api'
import { KeptRows, PriceRows } from './price-rows'
import { useMarketText } from './use-market-text'
import '../sheet.css'
import './market.css'

/**
 * Ending an event gives its prices back. The dialog says first what returns and what stays: the
 * listings the DM priced by hand since the event began keep that price. Afterwards a notification
 * reports what the server did, which is the number that counts.
 */
export function EndEventDialog({
  campaignId,
  event,
  snapshot,
  onClose,
  onDone,
}: {
  campaignId: string
  event: MarketEvent | null
  snapshot: Snapshot
  onClose: () => void
  /** The event is gone from the list: the caller puts focus somewhere that still exists. */
  onDone: () => void
}) {
  const { t } = useTranslation()
  const text = useMarketText()
  const end = useEndMarketEvent(campaignId)
  const preview = useMemo(() => (event ? previewEnd(snapshot, event) : null), [event, snapshot])
  // A retry after a failure repeats the request; another event is another request.
  const attempt = useRef({ eventId: '', requestId: '' })
  const failure = useRef<HTMLDivElement>(null)
  const failedAt = end.isError ? end.submittedAt : 0
  useEffect(() => {
    if (failedAt) failure.current?.focus()
  }, [failedAt])

  const close = () => {
    if (end.isPending) return
    end.reset()
    onClose()
  }

  const summary = (restored: number, kept: number) => {
    const parts: string[] = []
    if (restored > 0) parts.push(t('market.end.restored', { count: restored }))
    if (kept > 0) parts.push(t('market.end.kept', { count: kept }))
    return parts.length === 0 ? t('market.end.nothing') : parts.join('; ')
  }

  const submit = async () => {
    if (!event) return
    if (attempt.current.eventId !== event.id)
      attempt.current = { eventId: event.id, requestId: newRequestId() }
    try {
      const result = await end.mutateAsync({
        eventId: event.id,
        revision: event.revision,
        requestId: attempt.current.requestId,
      })
      notifications.show({
        message: t('market.end.done', {
          name: event.name,
          summary: summary(result.restored.length, result.kept.length),
        }),
        closeButtonProps: { 'aria-label': t('common.close'), size: 44 } as never,
      })
      end.reset()
      onClose()
      onDone()
    } catch {
      /* the alert below words it */
    }
  }

  const code: MarketErrorCode | null = errorCode(end.error)
  // An event that already ended (or whose revision moved) is read again; nothing is left to retry.
  const settled = code === 'ended' || code === 'gone'

  return (
    <Modal
      opened={event !== null}
      onClose={close}
      title={t('market.end.title', { name: event?.name ?? '' })}
      closeOnEscape={!end.isPending}
      closeOnClickOutside={!end.isPending}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ content: 'mk-end' }}
      centered
    >
      {event && preview && (
        <div className="mk-end-body">
          <p className="eco-quiet user-copy">{text.effect(event, snapshot)}</p>
          <p className="mk-end-summary" data-autofocus tabIndex={-1}>
            {summary(preview.restored.length, preview.kept.length)}
          </p>
          <PriceRows
            rows={preview.restored}
            snapshot={snapshot}
            label={t('market.end.restored', { count: preview.restored.length })}
          />
          {preview.kept.length > 0 && (
            <div className="mk-staying">
              <h3 className="eco-h">{t('market.end.staying')}</h3>
              <KeptRows rows={preview.kept} snapshot={snapshot} label={t('market.end.staying')} />
            </div>
          )}
          {code && (
            <Alert ref={failure} tabIndex={-1} color="red" role="alert">
              {t(`market.error.${code}` as 'market.error.unavailable')}
            </Alert>
          )}
          <div className="mk-end-actions">
            <Button
              variant={settled ? 'default' : 'subtle'}
              size="md"
              disabled={end.isPending}
              onClick={close}
            >
              {settled ? t('common.close') : t('market.end.cancel')}
            </Button>
            {!settled && (
              <Button size="md" loading={end.isPending} onClick={() => void submit()}>
                {end.isError ? t('common.retry') : t('market.end.action')}
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
