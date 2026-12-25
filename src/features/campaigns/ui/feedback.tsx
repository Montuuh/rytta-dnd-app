import { Alert, Group, Loader, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { WifiOff } from 'lucide-react'
import { LoadError } from '@/shared/ui/load-error'
import { MembershipError } from '../domain/campaign'
import { causeOf } from './load-cause'
import './feedback.css'

/** Loading and failure of one query. `cause` is the query's error object: it picks a specific
 * line (offline, forbidden, not found); every failure keeps a way out. */
export function QueryFeedback({
  pending,
  error,
  retry,
  cause,
  secondary = false,
  shape,
}: {
  pending: boolean
  error: boolean
  retry: () => void
  cause?: unknown
  /** A section beside the screen's main content: offline it is one quiet line, not a second card. */
  secondary?: boolean
  /** Drawn while it loads, in the place of what is coming; the words are then only heard. */
  shape?: ReactNode
}) {
  const { t } = useTranslation()
  if (pending && shape)
    return (
      <>
        <p role="status" className="visually-hidden">
          {t('common.loading')}
        </p>
        {shape}
      </>
    )
  if (pending)
    return (
      <Group role="status">
        <Loader size="sm" />
        <Text>{t('common.loading')}</Text>
      </Group>
    )
  if (error) {
    const kind = causeOf(cause)
    // RYT-128: offline, nothing went wrong with the screen itself. It reloads by itself once the
    // network returns (the app refetches what is on screen); Retry stays for the impatient.
    if (kind === 'offline' && secondary)
      return (
        <Text size="sm" c="dimmed" className="offline-inline">
          <WifiOff size={16} aria-hidden="true" />
          {t('query.offlineHint')}
        </Text>
      )
    // The access error of a campaign has a class of its own, and without a connection nothing else
    // is known: the notice reads the plain reason.
    const reason = kind === 'forbidden' || kind === 'offline' ? new Error(kind) : cause
    return <LoadError error={reason} onRetry={retry} />
  }
  return null
}
export function ActionFeedback({ error }: { error: Error | null }) {
  const { t } = useTranslation()
  return error ? (
    <Alert color="red" role="alert" title={t('action.error')}>
      {t(`action.${error instanceof MembershipError ? error.reason : 'unavailable'}`)}
    </Alert>
  ) : null
}
