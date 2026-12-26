import { Suspense, useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { useAuth } from '@/features/auth'
import { closeNotice } from '@/features/push'
import { lazyPart } from '@/shared/lib/failed-parts'
import { inUse } from '@/shared/ui/in-use'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { showOnScreen } from '@/shared/ui/show-context'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import { myShowsReadAt, useMyShows, useSaving, useShowsFollowed, useShowSignals } from '../api'
import { arrival, passingMs } from '../domain/arrival'
import { nextShow, placeOf } from '../domain/place'
import { tableMayLook } from '../domain/shared-view'
import type { MyShow } from '../domain/shows'
import { viewerLine } from '../domain/words'
import { diceRolling, handsOn, ignorePresses, ownTurn, somethingHalfDone } from './hands'
import { ShowLine } from './show-line'
import { useMarks } from './use-marks'

const loadViewer = () =>
  import('./shown-viewer').then((module) => ({ default: module.ShownViewer }))
const ShownViewer = lazyPart(loadViewer)

const none: MyShow[] = []
const noticeOf = (campaignId: string) => void closeNotice(`shown:${campaignId}`)

/** Whether somebody is looking, and since when: what was read before that may be over. */
function useAwake() {
  const [awake, setAwake] = useState(() => ({
    visible: document.visibilityState === 'visible',
    since: 0,
  }))
  useEffect(() => {
    const look = () =>
      setAwake({ visible: document.visibilityState === 'visible', since: Date.now() })
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])
  return awake
}

type Open = {
  show: MyShow
  /** Opened from the line, not by itself. */
  asked: boolean
  from: HTMLElement | null
}

/**
 * RYT-266 (M2): what the DM shows this person, over whatever page they are on. It opens by itself only
 * over a screen that nobody is using; anything else gets a line at the top (`arrival`). What is open
 * stays until its reader closes it, or until the DM stops showing it.
 */
export function ShowLayer(): ReactNode {
  const { t, i18n } = useTranslation()
  const { pathname } = useLocation()
  const place = placeOf(pathname)
  useShowSignals()
  const { data, dataUpdatedAt, refetch } = useMyShows()
  useShowsFollowed(data)
  const shows = data ?? none
  const { closed: closedHere, mark } = useMarks(data, dataUpdatedAt, refetch)
  const saving = useSaving()
  const awake = useAwake()
  // What counts is when the read left: one from before the phone slept may land after it wakes, with
  // something that was stopped meanwhile.
  const userId = useAuth().state.user?.id ?? ''
  const readAt = data ? myShowsReadAt(userId) : 0
  const fresh = awake.visible && readAt > 0 && readAt >= awake.since
  const landedLate = awake.visible && dataUpdatedAt >= awake.since && readAt < awake.since
  useEffect(() => {
    if (landedLate) void refetch()
  }, [landedLate, refetch])

  const [open, setOpen] = useState<Open | null>(null)
  /** The one the line at the top leads to. */
  const [lined, setLined] = useState<string | null>(null)
  /** Seen, and covered by something newer of another campaign: they never open by themselves again. */
  const [later, setLater] = useState<ReadonlySet<string>>(() => new Set())
  // What was open is still drawn while the curtain fades.
  const [drawn, setDrawn] = useState<Open | null>(null)
  if (open && drawn !== open) setDrawn(open)
  // Then it goes whole: a sheet opened later would take its empty node for one more thing to hide.
  const fading = open === null && drawn !== null
  useEffect(() => {
    if (!fading) return
    const timer = window.setTimeout(() => setDrawn(null), 400)
    return () => window.clearTimeout(timer)
  }, [fading])
  const [said, setSaid] = useState('')

  const next = nextShow(shows, closedHere, place)
  const waiting = next && next.show.id !== open?.show.id ? next : null
  const openIsOver = open !== null && !shows.some(({ id }) => id === open.show.id)
  const newer =
    waiting !== null &&
    (open === null ||
      openIsOver ||
      Date.parse(waiting.show.shown_at) > Date.parse(open.show.shown_at))
  const coming = newer ? waiting : null
  if (lined !== null && !shows.some(({ id, closed }) => id === lined && !closed) && !coming)
    setLined(null)

  const show = (next: Open) => {
    showOnScreen.set(true)
    // On the hub something of another campaign may take the place of what is still being shown.
    if (open && !openIsOver) setLater((before) => new Set(before).add(open.show.id))
    setLined(null)
    setSaid('')
    setOpen(next)
  }
  const hide = () => {
    showOnScreen.set(false)
    setOpen(null)
  }

  /** True once it is decided. */
  const decide = useEffectEvent((since: number) => {
    if (!coming) return true
    const { show: arrived, elsewhere } = coming
    const apart = elsewhere || tableMayLook(pathname, arrived.for_all)
    const early = performance.now() - since < passingMs
    // Not even the line moves the page under a finger.
    if (early && handsOn()) return false
    const result = arrival({
      busy: inUse() || somethingHalfDone(),
      ownTurn: ownTurn(),
      passing: early && (diceRolling() || saving),
      elsewhere: apart,
      showing: open !== null,
      lined: lined !== null || later.has(arrived.id),
    })
    if (result === 'wait') return false
    if (result === 'line') {
      // One of another campaign waits behind what is open.
      if (open && openIsOver) hide()
      setLined(arrived.id)
    } else show({ show: arrived, asked: false, from: null })
    return true
  })
  const comingId = coming && coming.show.id !== lined ? coming.show.id : null
  useEffect(() => {
    if (comingId === null || !fresh) return
    void loadViewer().catch(() => {
      // `PartBoundary` says it if it is still missing when it has to open.
    })
    const since = performance.now()
    let timer = 0
    const look = () => {
      if (!decide(since)) timer = window.setTimeout(look, 100)
    }
    timer = window.setTimeout(look, 0)
    return () => window.clearTimeout(timer)
  }, [comingId, fresh])

  // The DM stops showing it, or its time is over, and nothing takes its place.
  const stopped = useEffectEvent(() => {
    if (!open) return
    ignorePresses()
    hide()
    const { by } = open.show
    const words = by === null ? t('showing.stoppedDm') : t('showing.stopped', { name: by })
    setSaid(words)
    notifications.show({
      id: 'show-stopped',
      // The region below says it, politely.
      role: 'none',
      message: words,
      autoClose: 4000,
      withCloseButton: false,
      className: 'show-stopped',
    })
  })
  const overAlone = openIsOver && coming === null
  useEffect(() => {
    if (!overAlone) return
    const timer = window.setTimeout(() => stopped(), 0)
    return () => window.clearTimeout(timer)
  }, [overAlone])
  useEffect(() => () => showOnScreen.set(false), [])

  // A notice on the locked phone is over with what it told of: opened here, or no longer shown.
  const here = typeof place === 'object' ? place.campaign : null
  const told = here !== null && shows.some((entry) => entry.campaign_id === here && !entry.opened)
  useEffect(() => {
    if (here !== null && fresh && !told) noticeOf(here)
  }, [here, fresh, told])

  const close = () => {
    if (!open) return
    // What else there is comes as a line: whoever has just closed one thing is not given another.
    setLater((before) => new Set([...before, ...shows.map((entry) => entry.id)]))
    hide()
    mark(open.show, true)
  }
  const shown = () => {
    if (!open) return
    if (!open.asked) ignorePresses()
    noticeOf(open.show.campaign_id)
    mark(open.show, false)
  }

  const visible = place !== 'shared'
  const line = visible && !open && next !== null && next.show.id === lined ? next : null
  const lineBy = line?.show.by ?? null
  const lineCampaign = line?.elsewhere ? line.show.campaign : null
  const arrives = line
    ? [
        lineBy === null ? t('showing.arrivesDm') : t('showing.arrives', { name: lineBy }),
        lineCampaign,
      ]
        .filter(Boolean)
        .join('. ')
    : ''

  const viewed = drawn?.show
  const { key, others, more } = viewed
    ? viewerLine(viewed)
    : { key: 'showsDm' as const, others: [], more: 0 }
  const names = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format([
    ...others,
    ...(more > 0 ? [t('showing.more', { count: more })] : []),
  ])
  const name = viewed?.by ?? ''

  return (
    <>
      <p className="visually-hidden" role="status">
        {arrives || said}
      </p>
      {line && (
        <ShowLine
          by={lineBy}
          campaign={lineCampaign}
          onOpen={(from) => {
            ignoreSecondTap()
            show({ show: line.show, asked: true, from })
          }}
        />
      )}
      {viewed && visible && (
        <PartBoundary
          look="sheet"
          at={viewed.id}
          // The curtain could not be loaded: the line stays, to try again.
          onClose={() => {
            setLater((before) => new Set(before).add(viewed.id))
            hide()
          }}
        >
          <Suspense fallback={null}>
            <ShownViewer
              opened={open !== null}
              showId={viewed.id}
              onClose={close}
              onShown={shown}
              title={t(`showing.${key}`, { name, names })}
              content={viewed.content}
              picture={viewed.picture}
              alt={
                viewed.by === null
                  ? t('showing.pictureAltDm')
                  : t('showing.pictureAlt', { name: viewed.by })
              }
              returnFocus={drawn?.asked ? () => drawn.from : undefined}
            />
          </Suspense>
        </PartBoundary>
      )}
    </>
  )
}
