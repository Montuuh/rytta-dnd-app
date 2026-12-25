import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type SyntheticEvent,
  type TouchEvent,
} from 'react'
import { ActionIcon, Button, Modal } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import { useTopLayerKeys } from '@/shared/ui/top-layer-keys'
import { useBackToClose } from '@/shared/ui/use-back-to-close'
import { useZoomStage } from '@/shared/ui/use-zoom-stage'
import { ZoomStage } from '@/shared/ui/zoom-stage'
import type { ShowContent, ShownPicture } from '../domain/shows'
import { Paper } from './paper'
import { useShownPicture } from './use-shown-picture'
import './shown-viewer.css'

export type ShownViewerProps = {
  opened: boolean
  onClose: () => void
  /** Which one it is: the same thing shown again is another one. */
  showId?: string
  /** The dialog's name: "Olga te lo enseña", or its date in "Mostrado". */
  title: string
  content: ShowContent
  /** Its file, which the viewer signs; null for words alone. */
  picture: ShownPicture | null
  /** A picture still on this device, in its place: how a poster will look before it is sent. */
  src?: string | null
  /** For a picture without words of its own. */
  alt?: string
  actions?: ReactNode
  onPrevious?: () => void
  onNext?: () => void
  /** It is on screen, or something else has taken its place in the same curtain. */
  onShown?: () => void
  /** Where the keyboard goes on closing; by default, to what had it on opening. */
  returnFocus?: () => HTMLElement | null
}

const stop = (event: SyntheticEvent) => event.stopPropagation()
const planks = {
  '--shown-planks': `url("${import.meta.env.BASE_URL}tabletop/textures/floors/wood-rough.webp")`,
} as CSSProperties

/**
 * RYT-266 (M2, M4): the curtain with what is shown. A picture whole, never cropped, with the zoom of
 * every other; or a paper on its ground, which "Ampliar" writes larger instead of scaling. It is over
 * any sheet and under the question about unsaved changes, and the same in both themes.
 */
export function ShownViewer({
  opened,
  onClose,
  showId,
  title,
  content,
  picture,
  src: local,
  alt,
  actions,
  onPrevious,
  onNext,
  onShown,
  returnFocus,
}: ShownViewerProps): ReactNode {
  const { t } = useTranslation()
  const reduceMotion = useReducedMotion()
  const body = useRef<HTMLDivElement>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)

  // Each opening, and each thing that takes the place of another, starts whole and from the top.
  const what = JSON.stringify([showId, content, picture?.full_path, local])
  const [shown, setShown] = useState(() => ({
    opened,
    what,
    round: 0,
    large: false,
    swapped: false,
    opener: opened ? document.activeElement : null,
  }))
  if (shown.opened !== opened || (opened && shown.what !== what))
    setShown({
      opened,
      what,
      round: shown.round + 1,
      large: false,
      swapped: opened && shown.opened,
      opener: opened && !shown.opened ? document.activeElement : shown.opener,
    })

  const file = useShownPicture(local ? null : picture)
  const src = local ?? file.src
  const isPicture = content.kind === 'picture'
  const stage = useZoomStage({
    opened: opened && isPicture,
    round: shown.round,
    src,
    loading: file.waiting,
    unavailable: file.failed,
    width: picture?.width,
    height: picture?.height,
  })

  const requestClose = () => {
    if (!opened) return
    // What is behind comes back under the finger that closed this.
    ignoreSecondTap()
    onClose()
  }
  useBackToClose(opened, requestClose)
  useTopLayerKeys(opened, requestClose, (by) => (by < 0 ? onPrevious : onNext)?.())

  const giveFocusBack = useEffectEvent(() => {
    const opener = returnFocus ? returnFocus() : shown.opener
    const back = opener instanceof HTMLElement && opener !== document.body ? opener : null
    focusWhenReady(() => (back?.isConnected ? back : document.getElementById('main-content')), {
      preventScroll: true,
      leaving: document.querySelector('.shown-viewer [role="dialog"]'),
    })
  })
  const wasOpen = useRef(false)
  useEffect(() => {
    // Also when it closes by itself, because the DM stops showing it.
    if (wasOpen.current && !opened) giveFocusBack()
    wasOpen.current = opened
  }, [opened])

  const arrived = useEffectEvent(() => onShown?.())
  useEffect(() => {
    if (!opened) return
    body.current?.scrollTo(0, 0)
    arrived()
  }, [opened, what])

  const words = 'title' in content ? content.title.trim() : ''
  const name = words || t(`showing.kind.${content.kind}`)
  const pictureAlt = (isPicture && (content.alt.trim() || words)) || alt || ''
  const enlarged = isPicture ? stage.zoomed : shown.large
  const enlarge = () =>
    isPicture ? stage.toggle() : setShown((before) => ({ ...before, large: !before.large }))
  // As in the album: a swipe moves on while the whole picture shows.
  const swipeFrom = ({ touches }: TouchEvent) => {
    const first = touches.length === 1 ? touches[0] : null
    swipe.current = first ? { x: first.clientX, y: first.clientY } : null
  }
  const swipeTo = ({ changedTouches }: TouchEvent) => {
    const last = changedTouches[0]
    const from = swipe.current
    swipe.current = null
    if (!from || !last || (isPicture && stage.zoomed)) return
    const dx = last.clientX - from.x
    if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(last.clientY - from.y))
      (dx < 0 ? onNext : onPrevious)?.()
  }
  const Zoom = enlarged ? ZoomOut : ZoomIn
  const retry = file.failed && (
    <div className="shown-failed">
      {!isPicture && <p>{t('viewer.unavailable')}</p>}
      <Button variant="default" onClick={file.retry}>
        {t('common.retry')}
      </Button>
    </div>
  )
  const step = (go: (() => void) | undefined, side: 'previous' | 'next') => (
    <ActionIcon
      className="image-viewer-control shown-step"
      variant="subtle"
      size={44}
      radius="xl"
      aria-label={t(`showing.${side}`)}
      // At either end it stays, so the keyboard keeps its place.
      aria-disabled={!go || undefined}
      onClick={go}
    >
      {side === 'previous' ? (
        <ChevronLeft size={24} aria-hidden="true" />
      ) : (
        <ChevronRight size={24} aria-hidden="true" />
      )}
    </ActionIcon>
  )

  return (
    <Modal.Root
      opened={opened}
      onClose={requestClose}
      fullScreen
      zIndex={470}
      // A node of its own: the drawers of the kit hide from assistive technology whatever was in the
      // page when they opened, the shared one included.
      portalProps={{ reuseTargetNode: false }}
      closeOnEscape={false}
      returnFocus={false}
      transitionProps={{ transition: 'fade', duration: reduceMotion ? 0 : 160 }}
      classNames={{
        root: 'image-viewer shown-viewer',
        overlay: 'image-viewer-overlay',
        content: 'image-viewer-content shown-content',
        header: 'shown-bar',
        title: 'shown-title user-copy',
      }}
      // Portalled, but React still bubbles its events to whatever rendered it.
      onClick={stop}
      onPointerDown={stop}
      onPointerUp={stop}
      onMouseDown={stop}
    >
      <Modal.Overlay />
      <Modal.Content
        data-ground={content.kind}
        style={content.kind === 'poster' ? planks : undefined}
        onTouchStart={swipeFrom}
        onTouchEnd={swipeTo}
      >
        <Modal.Header>
          <ActionIcon
            className="image-viewer-control"
            variant="subtle"
            size={44}
            radius="xl"
            data-autofocus
            aria-label={t('common.close')}
            onClick={requestClose}
          >
            <X size={24} aria-hidden="true" />
          </ActionIcon>
          <Modal.Title>{title}</Modal.Title>
          {(!isPicture || stage.showing) && (
            <ActionIcon
              className="image-viewer-control"
              variant="subtle"
              size={44}
              radius="xl"
              aria-label={t('viewer.zoom')}
              aria-pressed={enlarged}
              onClick={enlarge}
            >
              <Zoom size={22} aria-hidden="true" />
            </ActionIcon>
          )}
        </Modal.Header>
        <p className="visually-hidden" role="status">
          {shown.swapped ? `${title}. ${name}` : ''}
        </p>
        {isPicture ? (
          <div className="shown-body" ref={body}>
            <ZoomStage stage={stage} alt={pictureAlt} under={file.under} onError={file.onError} />
            {(words || retry) && (
              <div className="shown-caption user-copy">
                {words && <p>{words}</p>}
                {retry}
              </div>
            )}
          </div>
        ) : (
          // Its scroll belongs to the keyboard too: a long letter has nothing to focus inside.
          <div
            className="shown-body shown-paper"
            ref={body}
            tabIndex={0}
            role="group"
            aria-label={name}
          >
            <Paper
              content={content}
              src={src ?? file.under}
              alt={pictureAlt}
              ratio={picture ? picture.width / picture.height : undefined}
              waiting={file.waiting}
              onPictureError={local ? undefined : file.onError}
              size="full"
              large={shown.large}
            />
            {retry}
          </div>
        )}
        {(onPrevious || onNext) && (
          <div className="shown-steps">
            {step(onPrevious, 'previous')}
            {step(onNext, 'next')}
          </div>
        )}
        {actions && <div className="image-viewer-actions">{actions}</div>}
      </Modal.Content>
    </Modal.Root>
  )
}
