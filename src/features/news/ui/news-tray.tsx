import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Text } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { Bell } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useConnectionPhase } from '@/shared/lib/connection-context'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/shared/ui/kit/empty'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { useMarkNewsSeen, useNewsList } from '../api'
import { groupNews, shownUntil } from '../domain/group'
import { groupHeading, trayEnd } from '../domain/text'
import { NewsRowLink } from './news-row'
import { useNewsText } from './use-news-text'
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
        title: 'nw-tray-title',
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
  const mark = useMarkNewsSeen()
  const rows = list.data?.rows
  // A warm cache may still call rows unseen that the last opening marked: wait for this
  // opening's own read before taking the marks or sending one.
  const fresh = list.isFetchedAfterMount && !list.isFetching ? rows : undefined
  // Taken once per opening, from the first list it shows: later reads say "seen" for them.
  const [unseen, setUnseen] = useState<ReadonlySet<string> | null>(null)
  const marked = useRef(false)
  const [now] = useState(() => Date.now())
  const end = useRef<HTMLParagraphElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const { mutate } = mark
  if (fresh && unseen === null)
    setUnseen(new Set(fresh.filter((row) => !row.seen && !row.undone).map((row) => row.id)))
  useEffect(() => {
    if (!fresh || marked.current || offline) return
    marked.current = true
    const until = shownUntil(fresh)
    if (until && fresh.some((row) => !row.seen && !row.undone))
      mutate({ campaignId, shownUntil: until })
  }, [fresh, offline, campaignId, mutate])

  const showMore = async () => {
    await list.fetchNextPage()
    // The button goes once the last page is in: focus stays on the list's end, not the page.
    requestAnimationFrame(() => {
      if (!more.current?.isConnected) end.current?.focus()
    })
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
              <ul className="nw-list">
                {group.rows.map((row) => (
                  <NewsRowLink
                    key={row.id}
                    row={row}
                    campaignId={campaignId}
                    unseen={unseen?.has(row.id) ?? false}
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
          ref={more}
          variant="default"
          fullWidth
          className="nw-more"
          loading={list.isFetchingNextPage}
          onClick={() => void showMore()}
        >
          {t('news.tray.more')}
        </Button>
      ) : (
        <p ref={end} tabIndex={-1} className="nw-end">
          {say(trayEnd(now, language))}
        </p>
      )}
    </div>
  )
}
