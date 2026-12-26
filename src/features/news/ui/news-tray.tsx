import { useLayoutEffect, useRef, useState } from 'react'
import { Alert, Button, Loader, Text } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { Bell } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useConnectionPhase } from '@/shared/lib/connection-context'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/shared/ui/kit/empty'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { useNewsList } from '../api'
import { groupNews } from '../domain/group'
import { isNewInTray } from '../domain/tray'
import { moveFocus } from './move-focus'
import { newsTray, useNewsTray } from './tray-store'
import { groupHeading, trayEnd } from '../domain/text'
import { NewsRowLink } from './news-row'
import { useNewsText } from './use-news-text'
import '@/shared/ui/rows.css'
import './news.css'

/**
 * N1: the tray, a bottom sheet on phones and a side panel from 48em. Opening it marks what it
 * shows as seen (N7); the rows that were unseen keep their mark while it stays open, although the
 * list reads again behind them.
 */
export function NewsTray({
  campaignId,
  opened,
  onClose,
  onLeave,
}: {
  campaignId: string
  opened: boolean
  /** Escape, Back or the close button: focus goes back to the bell. */
  onClose: () => void
  /** A row was touched: the page changes and focus goes to its main content. */
  onLeave: () => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const reduce = useReducedMotion()
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? '85dvh' : 'md'}
      title={t('news.title')}
      closeButtonProps={{ 'aria-label': t('news.tray.close'), size: 44 }}
      transitionProps={reduce ? { duration: 0 } : undefined}
      classNames={{
        content: phone ? 'nw-tray nw-tray-sheet' : 'nw-tray',
        header: 'nw-tray-head',
        body: 'nw-tray-body',
      }}
    >
      {opened && <TrayList campaignId={campaignId} onLeave={onLeave} />}
    </Drawer>
  )
}

function TrayList({ campaignId, onLeave }: { campaignId: string; onLeave: () => void }) {
  const { t } = useTranslation()
  const { say, language } = useNewsText()
  const phase = useConnectionPhase()
  const offline = phase === 'offline'
  const list = useNewsList(campaignId, !offline)
  const rows = list.data?.rows
  // A warm cache may still call rows unseen that the last opening marked: wait for this
  // opening's own read before taking the marks or sending one.
  const fresh = list.isFetchedAfterMount && !list.isFetching ? rows : undefined
  // The "new" marks and the bell's count come from one state (domain/tray.ts).
  const { view } = useNewsTray()
  const [now] = useState(() => Date.now())
  // Before paint, so the bell and the rows never disagree for a frame.
  useLayoutEffect(() => {
    if (fresh) newsTray.read(fresh)
  }, [fresh])

  // Busy, never disabled: the button keeps focus while the next page loads. Focus moves in the
  // same commit that brings the page (and may remove the button), before anything is painted.
  const asked = useRef<number | null>(null)
  const pages = list.data?.pages
  useLayoutEffect(() => {
    if (asked.current === null || !pages || pages.length <= asked.current) return
    asked.current = null
    moveFocus({ type: 'more-loaded', firstNewRow: pages.at(-1)?.rows[0]?.id ?? null })
  }, [pages])
  const showMore = () => {
    if (list.isFetchingNextPage) return
    asked.current = pages?.length ?? 0
    void list.fetchNextPage()
  }

  if (list.isPending && !rows)
    return offline ? (
      <Text className="nw-note">{t('news.tray.offline')}</Text>
    ) : (
      <div className="nw-loading" role="status" aria-label={t('common.loading')}>
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="nw-skeleton">
            <Skeleton className="nw-skeleton-chip" />
            <div className="nw-skeleton-lines">
              <Skeleton className="nw-skeleton-line" />
              <Skeleton className="nw-skeleton-line short" />
            </div>
          </div>
        ))}
      </div>
    )
  if (list.isError && !rows)
    return (
      <Alert color="red" role="alert" className="nw-error">
        <Text size="sm">{t('news.tray.loadError')}</Text>
        <Button mt="xs" variant="default" onClick={() => void list.refetch()}>
          {t('common.retry')}
        </Button>
      </Alert>
    )
  if (!rows || rows.length === 0)
    return (
      <Empty className="nw-empty">
        <EmptyHeader>
          <EmptyMedia variant="default" className="nw-empty-mark" aria-hidden="true">
            <Bell size={28} strokeWidth={1.5} />
          </EmptyMedia>
          <EmptyTitle className="nw-empty-title">{t('news.tray.empty')}</EmptyTitle>
          <EmptyDescription className="nw-empty-text">{t('news.tray.emptyHint')}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  const groups = groupNews(rows)
  const characters = new Set(rows.map((row) => row.character_id).filter(Boolean))
  return (
    <div className="nw-journal">
      {offline && <Text className="nw-note">{t('news.tray.offline')}</Text>}
      <div className="nw-groups">
        {groups.map((group) => {
          const headingId = `nw-group-${group.key}`
          return (
            <section key={group.key} className="nw-group" aria-labelledby={headingId}>
              <h3 id={headingId} className="nw-day">
                {say(groupHeading(group, now, language))}
              </h3>
              <ul className="rows nw-list">
                {group.rows.map((row) => (
                  <NewsRowLink
                    key={row.id}
                    row={row}
                    campaignId={campaignId}
                    unseen={isNewInTray(view, row.id)}
                    now={now}
                    showCharacter={characters.size > 1}
                    onOpen={onLeave}
                  />
                ))}
              </ul>
            </section>
          )
        })}
      </div>
      {list.hasNextPage ? (
        <Button
          variant="default"
          fullWidth
          className="nw-more"
          aria-busy={list.isFetchingNextPage || undefined}
          data-busy={list.isFetchingNextPage || undefined}
          leftSection={
            list.isFetchingNextPage ? <Loader size={16} aria-hidden="true" /> : undefined
          }
          onClick={showMore}
        >
          {t('news.tray.more')}
        </Button>
      ) : (
        <p tabIndex={-1} className="nw-end">
          {say(trayEnd(now, language))}
        </p>
      )}
    </div>
  )
}
