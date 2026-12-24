import { Suspense, useEffect, useRef, useState, type PointerEvent } from 'react'
import { ActionIcon, Button, Modal as MantineModal, Text } from '@mantine/core'
import { useElementSize } from '@mantine/hooks'
import {
  ChevronLeft,
  ChevronRight,
  Info,
  Lock,
  SmartphoneNfc,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  containedSize,
  isDoubleTap,
  minZoom,
  panBy,
  pinch,
  toggleZoom,
  wholePicture,
  type Point,
  type Tap,
  type Zoom,
} from '@/shared/ui/image-zoom'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { afterOverlayEntriesSettle, useBackToClose } from '@/shared/ui/use-back-to-close'
import { useCampaign } from '@/features/campaigns'
import { albumShowable, LiveHere, useLiveHere } from '@/features/showing'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { useShow } from '@/shared/ui/show-context'
import { useAlbumWrites, usePictureUrl } from '../album-api'
import { playersFind, portraitOf, type Album, type Picture } from '../domain/album'
import type { Chronicle } from '../domain/chronicle'
import { useSaveFailed, useUndoNotice } from './feedback'
import { PictureDetails } from './picture-details'
import { PictureImage } from './picture-thumb'

type Gesture =
  | { pinch: true; start: Zoom; from: readonly [Point, Point] }
  | { pinch: false; start: Zoom; from: Point; moved: boolean; last: Point }

/**
 * Á3: one picture at full screen; swipe or the arrow keys move along the list it was opened from.
 * A double tap, the zoom button or two fingers zoom up to 4× (the shared viewer's geometry); a
 * swipe moves on only at 1×. Escape and the arrows belong to the topmost layer.
 */
export function PictureViewer({
  pictures,
  index,
  album,
  chronicle,
  onShow,
  onClose,
}: {
  pictures: Picture[]
  index: number
  album: Album
  chronicle: Chronicle
  onShow: (id: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const writes = useAlbumWrites()
  const failed = useSaveFailed()
  const undoNotice = useUndoNotice()
  const [details, setDetails] = useState(!phone)
  // The picture the confirmation is about, fixed when it opens.
  const [confirming, setConfirming] = useState<Picture | null>(null)
  useBackToClose(true, onClose)
  const picture = pictures[index]!
  const campaign = useCampaign()
  const tools = useShow()
  const shown = useLiveHere(tools ? campaign.id : null, {
    bucket: 'chronicle-pictures',
    full: picture.full_path,
  })
  const showButton = useRef<HTMLButtonElement>(null)
  const thumb = usePictureUrl(tools ? picture.thumb_path : null).data ?? null
  const names = picture.people
    .map((id) => chronicle.people.find((p) => p.id === id)?.name)
    .filter(Boolean)
  const episodeTitle = chronicle.episodes.find((e) => e.number === picture.episode)?.title

  // Zoom: each picture starts whole.
  const stage = useRef<HTMLDivElement | null>(null)
  const size = useElementSize()
  const [zoomState, setZoomState] = useState({ id: picture.id, zoom: wholePicture })
  const zoom = zoomState.id === picture.id ? zoomState.zoom : wholePicture
  const latest = useRef<{ id: string; zoom: Zoom } | null>(null)
  const setZoom = (next: Zoom) => {
    latest.current = { id: picture.id, zoom: next }
    setZoomState({ id: picture.id, zoom: next })
  }
  const live = () => (latest.current?.id === picture.id ? latest.current.zoom : wholePicture)
  const zoomed = zoom.scale > minZoom
  const painted = containedSize(
    { width: picture.width, height: picture.height },
    { width: size.width, height: size.height },
    1,
  )
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<Gesture | null>(null)
  const lastTap = useRef<Tap | null>(null)

  // Keys read the state of this render, and the position they last moved to.
  const position = useRef(index)
  const shownIndex = useRef(index)
  const keys = useRef({ count: pictures.length, covered: false, onShow, onClose, pictures })
  useEffect(() => {
    // Only a new index resets the position: quick presses ahead of the render keep counting.
    if (shownIndex.current !== index) {
      shownIndex.current = index
      position.current = index
    }
    keys.current = {
      count: pictures.length,
      covered: confirming !== null || (phone && details),
      onShow,
      onClose,
      pictures,
    }
  })
  const step = (by: number) => {
    const { count, pictures: list } = keys.current
    const next = position.current + by
    if (next < 0 || next >= count) return
    position.current = next
    keys.current.onShow(list[next]!.id)
  }
  const stepRef = useRef(step)
  useEffect(() => {
    stepRef.current = step
  })
  useEffect(() => {
    // Capture phase: decides before a sheet or dialog above closes itself on the same Escape.
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target as HTMLElement | null
      if (keys.current.covered) return
      // An open list (a select's options) takes its own Escape and arrows.
      if (target?.closest('[aria-haspopup="listbox"][aria-expanded="true"], [role="listbox"]'))
        return
      if (event.key === 'Escape') {
        keys.current.onClose()
        return
      }
      if (target?.closest('input, textarea, select')) return
      if (event.key === 'ArrowLeft') stepRef.current(-1)
      else if (event.key === 'ArrowRight') stepRef.current(1)
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [])

  // The picture on screen, null once the viewer closes; `onLeave` is told when it stops being so.
  const showing = useRef<string | null>(null)
  const onLeave = useRef<(() => void) | null>(null)
  useEffect(() => {
    showing.current = picture.id
    return () => {
      showing.current = null
      onLeave.current?.()
      onLeave.current = null
    }
  }, [picture.id])
  const remove = async (target: Picture) => {
    setConfirming(null)
    // The confirmation gives its history entry back first: that step back would bring the address of
    // the removed picture again, and the viewer would close.
    await afterOverlayEntriesSettle()
    // The viewer moves on first: the removed picture leaves the list it shows.
    const at = pictures.findIndex((p) => p.id === target.id)
    const neighbour = pictures[at + 1] ?? pictures[at - 1]
    if (neighbour) {
      // The address changes in its own time: taken out before that, the picture would read as a link
      // to one that is gone, and the viewer would close. Back pressed meanwhile brings the old address
      // again, so it is asked for once more; the removal is sent in any case.
      for (let tries = 0; tries < 3 && showing.current === target.id; tries += 1) {
        const left = new Promise<void>((resolve) => (onLeave.current = resolve))
        keys.current.onShow(neighbour.id)
        await Promise.race([left, new Promise((resolve) => setTimeout(resolve, 250))])
      }
    } else onClose()
    try {
      const saved = await writes.remove.mutateAsync({
        id: target.id,
        revision: target.revision,
        removed: true,
      })
      undoNotice(t('chronicles.album.removedDone'), async () => {
        await writes.remove
          .mutateAsync({ id: saved.id, revision: saved.revision, removed: false })
          .then(() => undefined)
          .catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }
  const askRemove = () =>
    portraitOf(picture, chronicle.people).length ? setConfirming(picture) : void remove(picture)
  const confirmUsers = confirming ? portraitOf(confirming, chronicle.people) : []

  const geometry = () => {
    const rect = stage.current?.getBoundingClientRect()
    const room = { width: rect?.width ?? 0, height: rect?.height ?? 0 }
    return {
      stage: room,
      picture: containedSize({ width: picture.width, height: picture.height }, room, 1),
      rect,
    }
  }
  const local = (event: PointerEvent, rect: DOMRect | undefined): Point => ({
    x: event.clientX - (rect ? rect.left + rect.width / 2 : 0),
    y: event.clientY - (rect ? rect.top + rect.height / 2 : 0),
  })
  const begin = (moved: boolean) => {
    const [first, second] = [...pointers.current.values()]
    gesture.current = second
      ? { pinch: true, start: live(), from: [first!, second] }
      : first
        ? { pinch: false, start: live(), from: first, moved, last: first }
        : null
  }
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if ((event.target as HTMLElement).closest('button')) return
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // A pointer the browser no longer tracks cannot be captured; the gesture still works.
    }
    pointers.current.set(event.pointerId, local(event, geometry().rect))
    begin(pointers.current.size > 1)
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return
    const { stage: room, picture: box, rect } = geometry()
    pointers.current.set(event.pointerId, local(event, rect))
    const active = gesture.current
    if (!active) return
    const [first, second] = [...pointers.current.values()]
    if (!first) return
    if (active.pinch) {
      if (second) setZoom(pinch(active.start, active.from, [first, second], box, room))
      return
    }
    active.last = first
    const delta = { x: first.x - active.from.x, y: first.y - active.from.y }
    if (!active.moved && Math.hypot(delta.x, delta.y) < 6) return
    active.moved = true
    if (active.start.scale > minZoom) setZoom(panBy(active.start, delta, box, room))
  }
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const point = pointers.current.get(event.pointerId)
    if (!point) return
    pointers.current.delete(event.pointerId)
    const active = gesture.current
    if (pointers.current.size > 0) {
      begin(true)
      return
    }
    gesture.current = null
    if (cancelled || !active || active.pinch) {
      lastTap.current = null
      return
    }
    if (active.moved) {
      lastTap.current = null
      // A swipe moves on only when the whole picture shows.
      const dx = active.last.x - active.from.x
      const dy = active.last.y - active.from.y
      if (
        active.start.scale <= minZoom &&
        event.pointerType !== 'mouse' &&
        Math.abs(dx) > 50 &&
        Math.abs(dx) > Math.abs(dy)
      )
        step(dx < 0 ? 1 : -1)
      return
    }
    const tap = { ...point, time: event.timeStamp }
    if (!isDoubleTap(lastTap.current, tap)) {
      lastTap.current = tap
      return
    }
    lastTap.current = null
    const { stage: room, picture: box } = geometry()
    setZoom(toggleZoom(live(), point, box, room))
  }

  const panel = (
    <PictureDetails
      key={picture.id}
      picture={picture}
      album={album}
      chronicle={chronicle}
      onRemove={askRemove}
    />
  )

  return (
    <>
      <MantineModal.Root
        opened
        onClose={onClose}
        fullScreen
        closeOnEscape={false}
        transitionProps={{ duration: 0 }}
        classNames={{ content: 'chr-viewer-content', body: 'chr-viewer-content' }}
      >
        <MantineModal.Overlay />
        <MantineModal.Content aria-label={picture.caption || t('chronicles.album.noCaption')}>
          <div className={`chr-viewer${details && !phone ? ' with-details' : ''}`}>
            <div className="chr-viewer-main">
              <div className="chr-viewer-top">
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  size={44}
                  aria-label={t('common.close')}
                  onClick={onClose}
                  data-autofocus
                >
                  <X size={22} aria-hidden="true" />
                </ActionIcon>
                <span className="chr-viewer-pos" aria-live="polite">
                  {t('chronicles.album.position', { index: index + 1, count: pictures.length })}
                </span>
                <span className="chr-viewer-tools">
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size={44}
                    aria-label={t('viewer.zoom')}
                    aria-pressed={zoomed}
                    onClick={() => {
                      const { stage: room, picture: box } = geometry()
                      setZoom(toggleZoom(live(), { x: 0, y: 0 }, box, room))
                    }}
                  >
                    {zoomed ? (
                      <ZoomOut size={22} aria-hidden="true" />
                    ) : (
                      <ZoomIn size={22} aria-hidden="true" />
                    )}
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size={44}
                    className={details ? 'is-on' : undefined}
                    aria-label={t('chronicles.album.details')}
                    aria-expanded={details}
                    onClick={() => setDetails((open) => !open)}
                  >
                    <Info size={22} aria-hidden="true" />
                  </ActionIcon>
                </span>
              </div>
              <div
                ref={(node) => {
                  stage.current = node
                  size.ref(node)
                }}
                className="chr-viewer-stage"
                data-zoomed={zoomed || undefined}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={(event) => onPointerEnd(event, false)}
                onPointerCancel={(event) => onPointerEnd(event, true)}
              >
                {index > 0 && !zoomed && (
                  <ActionIcon
                    className="chr-viewer-step is-prev"
                    variant="default"
                    size={48}
                    aria-label={t('chronicles.album.previous')}
                    onClick={() => step(-1)}
                  >
                    <ChevronLeft size={24} aria-hidden="true" />
                  </ActionIcon>
                )}
                <PictureImage
                  key={picture.id}
                  path={picture.full_path}
                  alt={picture.alt || picture.caption}
                  className="chr-viewer-image"
                  eager
                  status
                  style={{
                    width: painted.width || undefined,
                    height: painted.height || undefined,
                    transform: `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.scale})`,
                  }}
                />
                {index < pictures.length - 1 && !zoomed && (
                  <ActionIcon
                    className="chr-viewer-step is-next"
                    variant="default"
                    size={48}
                    aria-label={t('chronicles.album.next')}
                    onClick={() => step(1)}
                  >
                    <ChevronRight size={24} aria-hidden="true" />
                  </ActionIcon>
                )}
              </div>
              <div className="chr-viewer-caption">
                {picture.caption && (
                  <p className="user-copy">
                    {picture.caption}
                    {picture.dm_only && (
                      <span className="chr-secret-mark">
                        <Lock size={12} aria-hidden="true" /> {t('chronicles.dmOnly')}
                      </span>
                    )}
                  </p>
                )}
                <span className="chr-meta user-copy">
                  {[
                    picture.episode === null
                      ? t('chronicles.album.unfiled')
                      : t('chronicles.ep', { number: picture.episode }),
                    episodeTitle,
                    names.join(', '),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {shown && (
                  <Suspense fallback={null}>
                    <LiveHere
                      item={shown}
                      onStopped={() =>
                        focusWhenReady(() => showButton.current, { preventScroll: true })
                      }
                    />
                  </Suspense>
                )}
                {tools && !shown && (
                  <Button
                    ref={showButton}
                    className="chr-viewer-show"
                    leftSection={<SmartphoneNfc size={18} aria-hidden="true" />}
                    onClick={() =>
                      tools.show(
                        albumShowable(picture, {
                          src: thumb,
                          playersRead:
                            (campaign.player_modules ?? []).includes('chronicles') &&
                            playersFind(album, picture),
                          unnamed: t('showing.kind.picture'),
                        }),
                      )
                    }
                  >
                    {t('showing.show')}
                  </Button>
                )}
              </div>
            </div>
            {details && !phone && (
              <aside className="chr-viewer-details" aria-label={t('chronicles.album.details')}>
                {panel}
              </aside>
            )}
          </div>
        </MantineModal.Content>
      </MantineModal.Root>

      {phone && (
        <Drawer
          opened={details}
          onClose={() => setDetails(false)}
          position="bottom"
          size="auto"
          title={t('chronicles.album.details')}
          closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
          classNames={{ content: 'chr-sheet', body: 'chr-sheet-body' }}
          zIndex={320}
        >
          {panel}
        </Drawer>
      )}

      <Modal
        opened={confirming !== null}
        onClose={() => setConfirming(null)}
        title={t('chronicles.album.removeTitle')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        centered
        zIndex={340}
      >
        <Text className="user-copy">
          {t('chronicles.album.removeUsed', {
            names: confirmUsers.map((p) => p.name).join(', '),
          })}
        </Text>
        <div className="chr-confirm-actions">
          <Button variant="default" onClick={() => setConfirming(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            color="red"
            variant="light"
            onClick={() => confirming && void remove(confirming)}
            data-autofocus
          >
            {t('chronicles.album.remove')}
          </Button>
        </div>
      </Modal>
    </>
  )
}
