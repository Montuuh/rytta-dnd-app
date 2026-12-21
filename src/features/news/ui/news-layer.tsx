import { useEffect, useRef, useState } from 'react'
import { UnstyledButton } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
import { Outlet, useLocation, useMatch } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { useCampaign, useCampaignView, useIsRealDm } from '@/features/campaigns'
import { encountersQuery, isLive } from '@/features/combat'
import { config } from '@/shared/lib/config'
import { useConnectionPhase } from '@/shared/lib/connection-context'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import {
  useMarkCardShown,
  useModuleSeenOnVisit,
  useNewsList,
  useNewsSignals,
  useNewsSummary,
} from '../api'
import { lootCardWanted, pickLootCard, type LootCard } from '../domain/card'
import { dismissNotice, foldArrivals, initialNotice, newsNoticeId } from '../domain/fold'
import { moduleOfPath } from '../domain/route'
import { noticeLines } from '../domain/text'
import { LootCardDialog } from './loot-card'
import { NewsTray } from './news-tray'
import { bellSelector, newsTray, useNewsTray } from './tray-store'
import { useNewsText } from './use-news-text'
import './news.css'

/** Loot older than the page load gets the card; what arrives later gets the notice. */
const appStartedAt = typeof performance === 'undefined' ? Date.now() : performance.timeOrigin
/** Card rows closed in this app session, kept across campaign switches. */
const cardsDone = new Set<string>()

/**
 * RYT-254: route wrapper for campaign pages, as the AI pending layer. For a Player (not the DM,
 * not the Player preview, not the table display) it keeps the counts live, folds arrivals into
 * one notice (N3), hosts the tray the header bell opens (N1), shows the loot card once (N4) and
 * clears a module's dot when its screen is visited (N7).
 */
export function NewsLayer() {
  return (
    <>
      <Outlet />
      {config.VITE_DATA_MODE === 'supabase' && <PlayerGate />}
    </>
  )
}

function PlayerGate() {
  const campaign = useCampaign()
  const realDm = useIsRealDm()
  const { playerPreview } = useCampaignView()
  const table = useMatch('/campaign/:campaignId/combat/:encounterId/table')
  if (realDm || playerPreview || table) return null
  return <PlayerNews key={campaign.id} campaignId={campaign.id} />
}

function PlayerNews({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation()
  const { say, options } = useNewsText()
  const { state } = useAuth()
  const { pathname } = useLocation()
  const phase = useConnectionPhase()
  const online = phase !== 'offline'
  const tray = useNewsTray()
  useEffect(() => newsTray.host(campaignId), [campaignId])
  useNewsSignals(online)
  const summary = useNewsSummary(campaignId, online)
  const module = moduleOfPath(pathname)
  useModuleSeenOnVisit(campaignId, module ?? 'party', online && module !== null)

  // Combat: never interrupt a turn with the card. The encounters already read are enough.
  const encounters = useQuery({
    ...encountersQuery(state.user?.id ?? '', campaignId),
    enabled: false,
  })
  const combatLive =
    /\/combat(?:\/|$)/.test(pathname) ||
    (encounters.data ?? []).some((encounter) => isLive(encounter.status))

  // The notice starts from what the first summary already counted; later arrivals fold into it.
  const notice = useRef(initialNotice)
  const shown = useRef(false)
  const [announce, setAnnounce] = useState('')
  const speaking = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(speaking.current), [])
  const latest = summary.data?.latest_at ?? null
  const [since, setSince] = useState<string | null>(null)
  if (summary.data && since === null) setSince(latest ?? new Date(0).toISOString())
  const arrived = !!latest && since !== null && Date.parse(latest) > Date.parse(since)
  const wantCard = lootCardWanted(summary.data, { player: true, combatLive, online })
  const list = useNewsList(campaignId, online && (arrived || wantCard))
  const rows = list.data?.rows

  useEffect(() => {
    if (!rows || since === null) return
    const start = notice.current.since === null ? { ...notice.current, since } : notice.current
    const result = foldArrivals(start, rows, { trayOpen: tray.open })
    notice.current = result.state
    if (!result.notice) return
    const folded = result.state.arrivals
      .map((id) => rows.find((row) => row.id === id))
      .filter((row) => row !== undefined)
    const text = noticeLines(
      result.notice.kind === 'one'
        ? result.notice
        : { kind: 'many', count: result.notice.count, rows: folded },
      options,
    )
    const title = say(text.title)
    const message = say(text.message)
    const id = newsNoticeId(campaignId)
    const content = {
      id,
      // The layer's own polite region speaks; the notice itself is not a second alert.
      role: 'group' as const,
      'aria-label': t('news.title'),
      icon: <Bell size={18} aria-hidden="true" />,
      title,
      autoClose: 8000,
      className: 'nw-notice',
      onClose: () => {
        shown.current = false
        notice.current = dismissNotice(notice.current)
      },
      message: (
        <span className="nw-notice-body">
          {message && <span className="nw-notice-text user-copy">{message}</span>}
          <UnstyledButton
            className="nw-notice-action"
            onClick={() => {
              notifications.hide(id)
              newsTray.open(null)
            }}
          >
            {t('news.notice.view')}
          </UnstyledButton>
        </span>
      ),
    }
    if (shown.current) notifications.update(content)
    else notifications.show(content)
    shown.current = true
    // Emptied first, so a second identical arrival is announced again.
    const spoken = t('news.notice.announce', { text: message ? `${title}. ${message}` : title })
    setAnnounce('')
    window.clearTimeout(speaking.current)
    speaking.current = window.setTimeout(() => setAnnounce(spoken), 150)
  }, [rows, since, tray.open, campaignId, options, say, t])

  // Opening the tray takes the notice's place.
  useEffect(() => {
    if (!tray.open || !shown.current) return
    notifications.hide(newsNoticeId(campaignId))
    shown.current = false
    notice.current = dismissNotice(notice.current)
  }, [tray.open, campaignId])
  useEffect(
    () => () => {
      notifications.hide(newsNoticeId(campaignId))
    },
    [campaignId],
  )

  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(cardsDone))
  const card: LootCard | null =
    wantCard && !tray.open && rows
      ? pickLootCard(
          rows.filter((row) => !closed.has(row.id)),
          appStartedAt,
        )
      : null
  const markCard = useMarkCardShown()
  const leaving = useRef(false)

  const closeTray = () => {
    const opener = newsTray.get().opener
    newsTray.close()
    if (leaving.current) {
      // A row led elsewhere: the layout's route effect puts focus on the new page.
      leaving.current = false
      return
    }
    const target = () =>
      (opener?.isConnected ? opener : null) ??
      document.querySelector<HTMLElement>(bellSelector) ??
      document.querySelector<HTMLElement>('main')
    // Focus moves before the sheet unmounts, so it never rests on the page in between.
    target()?.focus({ preventScroll: true })
    focusWhenReady(target, { leaving: '.nw-tray' })
  }

  return (
    <>
      <div className="visually-hidden" role="status" aria-live="polite">
        {announce}
      </div>
      <NewsTray
        campaignId={campaignId}
        opened={tray.open}
        onClose={closeTray}
        onLeave={() => {
          leaving.current = true
          closeTray()
        }}
      />
      <LootCardDialog
        card={card}
        campaignId={campaignId}
        onDone={(done) => {
          for (const id of done.ids) cardsDone.add(id)
          setClosed(new Set(cardsDone))
          if (online) markCard.mutate({ campaignId, ids: done.ids })
        }}
      />
    </>
  )
}
