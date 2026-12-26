import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { notifications } from '@mantine/notifications'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Outlet, useLocation } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { config } from '@/shared/lib/config'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { NoteSlotContext, type NotePlace } from '@/shared/ui/note-slot-context'
import { Drawer } from '@/shared/ui/overlays'
import { chroniclesQuery, useChronicleAccess } from '../api'
import { playerView } from '../domain/chronicle'
import { liveCode } from '../domain/live'
import { useCloseSession, useLive, useLiveQueue, useOpenSession, type SentNote } from '../live-api'
import { LiveContext, type LiveTools } from './live-context'
import { NoteComposer } from './live-composer'
import { NoteLog } from './live-log'
import { NoteButton } from './note-button'
import { UndoLine } from './undo-line'
import './live.css'

/** Screens where play happens: the Note button shows there before the session's first note. */
const playScreen = (pathname: string) =>
  /\/campaign\/[^/]+\/(session|combat|tabletop)(\/|$)/.test(pathname)
const bookScreen = (pathname: string) => /\/chronicles\/book(\/|$)/.test(pathname)

/**
 * Where the keyboard goes when the sheet closes: the button that opened it, or the Note button that
 * stands in its place now (the fight ended meanwhile), or the page.
 */
const returnTo = (opener: HTMLElement | null) =>
  [opener, ...document.querySelectorAll<HTMLElement>('.live-quill')].find(
    (button) => button?.isConnected && button.getClientRects().length > 0,
  ) ?? document.getElementById('main-content')

/**
 * RYT-218 (S1 A): the campaign's live notes. While a session is open the screens draw a Note button
 * in the place they keep for it (`NoteSlot`); on the play screens it is there before the first note
 * too. The Libro shows the whole session sheet instead of the button.
 */
export function ChronicleLiveLayer() {
  const { open, campaign, userId } = useChronicleAccess()
  if (!open || config.VITE_DATA_MODE !== 'supabase') return <Outlet />
  return <LiveNotes key={`${campaign.id}:${userId}`} />
}

function LiveNotes() {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const { userId } = useChronicleAccess()
  const { pathname } = useLocation()
  const [sheet, setSheet] = useState(false)
  const book = bookScreen(pathname)
  const live = useLive(true)
  const session = live.data?.session ?? null
  const queue = useLiveQueue()
  const close = useCloseSession()
  const start = useOpenSession()
  const waiting = queue.queue.filter((n) => !n.failed).length
  const failed = queue.queue.length - waiting
  const dm = campaign.role === 'dm' && live.data?.dm === true
  const cast = useQuery({
    ...chroniclesQuery(userId, campaign.id),
    enabled: sheet || book || session !== null,
  })
  const people = useMemo(
    () => (cast.data ? (campaign.role === 'dm' ? cast.data : playerView(cast.data)).people : []),
    [campaign.role, cast.data],
  )
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])

  // S5 A: a milestone joins the life line as soon as it arrives, with Undo.
  const announce = useEffectEvent(({ queued, note, fresh }: SentNote) => {
    if (!fresh || !note || queued.payload.kind !== 'milestone') return
    const id = `live-${note.id}`
    notifications.show({
      id,
      message: (
        <UndoLine
          id={id}
          text={t('live.milestoneAdded', {
            name: byId.get(note.person_id ?? '')?.name ?? t('live.someone'),
          })}
          onUndo={async () => {
            try {
              await queue.remove.mutateAsync(note)
            } catch (error) {
              notifications.show({
                color: 'red',
                message: t(`live.failed.${liveCode(error instanceof Error ? error.message : '')}`),
              })
            }
          }}
        />
      ),
      autoClose: 10_000,
      withCloseButton: true,
      closeButtonProps: { 'aria-label': t('common.close'), size: 44 } as never,
    })
  })
  useEffect(() => {
    if (queue.sent) announce(queue.sent)
  }, [queue.sent])

  const opener = useRef<HTMLElement | null>(null)
  const openSheet = useCallback((from?: HTMLElement) => {
    const active = document.activeElement
    opener.current = from ?? (active instanceof HTMLElement ? active : null)
    setSheet(true)
  }, [])
  const closeSheet = () => {
    setSheet(false)
    focusWhenReady(() => returnTo(opener.current), { preventScroll: true })
  }
  const tools = useMemo<LiveTools>(
    () => ({ live, queue, people, dm, close, start, openSheet: () => openSheet() }),
    [live, queue, people, dm, close, start, openSheet],
  )
  const shown = !book && (session !== null || queue.queue.length > 0 || playScreen(pathname))
  const slot = useCallback(
    (place: NotePlace) =>
      shown ? (
        <NoteButton place={place} waiting={waiting} failed={failed} onOpen={openSheet} />
      ) : null,
    [shown, waiting, failed, openSheet],
  )

  return (
    <LiveContext.Provider value={tools}>
      <NoteSlotContext.Provider value={slot}>
        <Outlet />
      </NoteSlotContext.Provider>
      <Drawer
        opened={sheet}
        onClose={closeSheet}
        returnFocus={false}
        position="bottom"
        size="auto"
        title={
          session
            ? t('live.sheetTitle', { n: session.episode })
            : t('live.sheetFirst', { n: live.data?.next_episode ?? 1 })
        }
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        classNames={{ content: 'live-sheet', title: 'live-sheet-title' }}
      >
        {!queue.stored && <p className="live-warning">{t('live.notStored')}</p>}
        {/* The notes this device still holds, so a refused one can be retried or discarded here. */}
        <NoteLog
          notes={[]}
          queued={queue.queue}
          people={byId}
          me={userId}
          dm={dm}
          onRetry={queue.retry}
          onDiscard={queue.discard}
        />
        <NoteComposer
          people={people}
          dm={dm}
          autoFocus
          onNote={async (payload, picture) => {
            await queue.add(payload, picture)
            closeSheet()
          }}
        />
      </Drawer>
    </LiveContext.Provider>
  )
}
