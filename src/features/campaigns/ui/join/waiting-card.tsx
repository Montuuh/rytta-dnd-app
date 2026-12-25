import { Alert, Button, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/shared/ui/kit/item'
import { myJoinRequestsQuery, useJoinAction, useJoinSignals } from '../../join-api'
import { joinRequestState } from '../../domain/join-status'
import { HourglassGlyph } from '@/shared/ui/glyphs/drawings/hourglass'
import './join.css'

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
    <ItemGroup className="tw:gap-2">
      {waiting.map((row) => {
        const cancelling =
          withdraw.isPending &&
          withdraw.variables?.kind === 'withdraw' &&
          withdraw.variables.requestId === row.id
        return (
          <Item key={row.id} role="listitem" variant="outline" className="tw:gap-3 tw:bg-card">
            <ItemMedia
              aria-hidden="true"
              className="tw:size-9 tw:rounded-md tw:bg-muted tw:text-primary"
            >
              <HourglassGlyph size={20} />
            </ItemMedia>
            <ItemContent className="tw:min-w-0 tw:basis-48">
              <ItemTitle className="user-copy tw:text-base tw:font-semibold tw:line-clamp-2">
                {row.campaign_name}
              </ItemTitle>
              <ItemDescription className="user-copy tw:line-clamp-none tw:text-sm">
                {t('join.waiting', { dm: row.dm_name ?? t('join.theDm') })}
              </ItemDescription>
            </ItemContent>
            <ItemActions className="tw:ml-auto">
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
            </ItemActions>
            {failedId === row.id && (
              <Alert color="red" role="alert" className="tw:basis-full">
                <Text size="sm">{t('join.cancelFailed')}</Text>
              </Alert>
            )}
          </Item>
        )
      })}
    </ItemGroup>
  )
}
