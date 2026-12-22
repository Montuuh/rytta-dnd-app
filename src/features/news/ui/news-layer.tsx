import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { UnstyledButton } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
import { Outlet, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { useCampaign, useCampaignView, useIsRealDm } from '@/features/campaigns'
import { encountersQuery, isLive } from '@/features/combat'
import { config } from '@/shared/lib/config'
import { useConnectionPhase } from '@/shared/lib/connection-context'
import {
  useMarkCardShown,
  useMarkNewsSeen,
  useMarkOnLeave,
  useModuleSeenOnVisit,
  useNewsList,
  useNewsSignals,
  useNewsSummary,
} from '../api'
import { lootCardWanted, pickLootCard, type LootCard } from '../domain/card'
import { dismissNotice, foldArrivals, initialNotice, newsNoticeId } from '../domain/fold'
import { moduleOfPath, newsServedOn } from '../domain/route'
import { noticeLines } from '../domain/text'
import { markOnEnd } from '../domain/tray'
import { LootCardDialog } from './loot-card'
import { NewsTray } from './news-tray'
import { moveFocus } from './move-focus'
import { newsTray, useNewsTray } from './tray-store'
import { useNewsText } from './use-news-text'
import './news.css'

/** Loot older than the page load gets the card; what arrives later gets the notice. */
const appStartedAt = typeof performance === 'undefined' ? Date.now() : performance.timeOrigin
const headerHeight = () => document.querySelector<HTMLElement>('.app-header')?.offsetHeight ?? 0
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
  const { pathname } = useLocation()
  if (realDm || playerPreview || !newsServedOn(pathname)) return null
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
  const trayOpen = tray.view.open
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
    const result = foldArrivals(start, rows, { trayOpen })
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
      // Under the whole header, tab bar included, whatever its height (large text, a long name).
      style: { '--nw-notice-top': `${headerHeight()}px` } as CSSProperties,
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
  }, [rows, since, trayOpen, campaignId, options, say, t])

  // Opening the tray takes the notice's place.
  useEffect(() => {
    if (!trayOpen || !shown.current) return
    notifications.hide(newsNoticeId(campaignId))
    shown.current = false
    notice.current = dismissNotice(notice.current)
  }, [trayOpen, campaignId])
  useEffect(
    () => () => {
      notifications.hide(newsNoticeId(campaignId))
    },
    [campaignId],
  )

  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(cardsDone))
  const card: LootCard | null =
    wantCard && !trayOpen && rows
      ? pickLootCard(
          rows.filter((row) => !closed.has(row.id)),
          appStartedAt,
        )
      : null
  const markCard = useMarkCardShown()
  const leaving = useRef(false)

  const markSeen = useMarkNewsSeen()
  const markOnLeave = useMarkOnLeave()
  const closeTray = () => {
    const { opener, view } = newsTray.get()
    // N7: closing marks what this opening showed, both pages and what arrived while it was open
    // (the server marks by time, so marking earlier would hide the next page's new rows).
    const until = online ? markOnEnd(view, rows) : null
    if (until) markSeen.mutate({ campaignId, shownUntil: until })
    newsTray.close()
    if (leaving.current) {
      leaving.current = false
      moveFocus({ type: 'row-opened' })
      return
    }
    moveFocus({ type: 'tray-closed' }, { opener, leaving: '.nw-tray' })
  }

  // The page hidden (reload, app switched or killed) or this layer leaving with the tray open:
  // what it showed is marked too, kept on the device until delivered.
  const leave = useRef(() => {})
  useEffect(() => {
    leave.current = () => {
      const until = markOnEnd(newsTray.get().view, rows)
      if (!until) return
      newsTray.sent(until)
      markOnLeave(campaignId, until)
    }
  })
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === 'hidden') leave.current()
    }
    const away = () => leave.current()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', away)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', away)
      away()
    }
  }, [])
  // Registered after the listeners: on leaving, their cleanup marks before the tray is reset.
  useEffect(() => newsTray.host(campaignId), [campaignId])

  return (
    <>
      <div className="visually-hidden" role="status" aria-live="polite">
        {announce}
      </div>
      <NewsTray
        campaignId={campaignId}
        opened={trayOpen}
        onClose={closeTray}
        onLeave={() => {
          leaving.current = true
          closeTray()
        }}
      />
      <LootCardDialog
        card={card}
        campaignId={campaignId}
        onDone={(done, viewing) => {
          for (const id of done.ids) cardsDone.add(id)
          setClosed(new Set(cardsDone))
          if (online) markCard.mutate({ campaignId, ids: done.ids })
          moveFocus({ type: viewing ? 'card-viewed' : 'card-kept' }, { leaving: '.nw-loot' })
        }}
      />
    </>
  )
}
