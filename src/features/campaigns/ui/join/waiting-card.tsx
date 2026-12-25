import { Alert, Button, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { myJoinRequestsQuery, useJoinAction, useJoinSignals } from '../../join-api'
import { joinRequestState } from '../../domain/join-status'
import { HourglassGlyph } from '@/shared/ui/glyphs/drawings/hourglass'
import '@/shared/ui/rows.css'

/**
 * RYT-245 (I6 B): My campaigns shows each of my requests still waiting for a DM, with its cancel.
 * The list follows the request signals, so an answer clears the card without a reload.
 */
export function WaitingRequests({ userId }: { userId: string }) {
  const { t } = useTranslation()
  const requests = useQuery(myJoinRequestsQuery(userId))
  const waiting = (requests.data ?? []).filter((row) => joinRequestState(row) === 'pending')
  useJoinSignals(waiting.length > 0 ? { kind: 'player', userId } : null)
  const withdraw = useJoinAction()
  const failedId =
    withdraw.isError && withdraw.variables?.kind === 'withdraw'
      ? withdraw.variables.requestId
      : null
  if (waiting.length === 0) return null
  return (
    <ul className="rows">
      {waiting.map((row) => {
        const cancelling =
          withdraw.isPending &&
          withdraw.variables?.kind === 'withdraw' &&
          withdraw.variables.requestId === row.id
        return (
          <li key={row.id} className="rows-line">
            <span className="rows-face" aria-hidden="true">
              <HourglassGlyph size={24} />
            </span>
            <span className="rows-words">
              <span className="rows-name user-copy">{row.campaign_name}</span>
              <span className="rows-note user-copy">
                {t('join.waiting', { dm: row.dm_name ?? t('join.theDm') })}
              </span>
            </span>
            <span className="rows-act">
              <Button
                variant="subtle"
                color="red"
                loading={cancelling}
                disabled={withdraw.isPending}
                aria-label={t('join.cancelLabel', { name: row.campaign_name })}
                onClick={() => withdraw.mutate({ kind: 'withdraw', requestId: row.id })}
              >
                {t('join.cancel')}
              </Button>
            </span>
            {failedId === row.id && (
              <Alert color="red" role="alert" flex="1 0 100%">
                <Text size="sm">{t('join.cancelFailed')}</Text>
              </Alert>
            )}
          </li>
        )
      })}
    </ul>
  )
}
