import { Alert, Button, Paper, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { EmptyPage } from '@/shared/ui/empty-page'
import { PageHead } from '@/shared/ui/page-head'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { useLastSummary } from '../summary-api'
import { authorName } from './words'
import '@fontsource-variable/literata/wght.css'
import './last-time.css'

/** RYT-258 (T3): `/session` for a Player, the last summary whole; Crónicas may be off for them. */
export function LastSummaryPage() {
  const { t, i18n } = useTranslation()
  const { data: last, isPending, isError, refetch } = useLastSummary()
  const played =
    last?.played_on &&
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long' }).format(
      new Date(`${last.played_on}T12:00:00`),
    )
  return (
    <Stack>
      <PageHead title={t('cover.lastTime')} />
      {isPending ? (
        <Paper p="lg" role="status" aria-label={t('common.loading')}>
          <Skeleton className="sum-loading-text" style={{ height: 160 }} />
        </Paper>
      ) : last === undefined && isError ? (
        <Alert color="red" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t('query.error')}</Text>
            <Button mih={44} variant="default" onClick={() => void refetch()}>
              {t('common.retry')}
            </Button>
          </Stack>
        </Alert>
      ) : !last ? (
        <EmptyPage
          painting="scenes/campfire"
          title={t('session.noRecapTitle')}
          text={t('session.noRecap')}
        />
      ) : (
        <Paper p="lg">
          <article className="last-summary">
            {last.episode !== null && (
              <p className="last-summary-where">
                {[t('cover.episode', { number: last.episode }), played].filter(Boolean).join(' · ')}
              </p>
            )}
            {last.title.trim() && <h2 className="user-copy">{last.title}</h2>}
            <p className="last-summary-text user-copy">{last.summary}</p>
            {last.author && (
              <p className="last-summary-where user-copy">
                {t('cover.toldBy', { name: authorName(t, last.author) })}
              </p>
            )}
          </article>
        </Paper>
      )}
    </Stack>
  )
}
