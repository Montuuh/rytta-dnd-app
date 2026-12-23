import {
  useEffect,
  useEffectEvent,
  useState,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react'
import { ActionIcon, Modal } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { X, ZoomIn, ZoomOut } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from './focus-when-ready'
import { useBackToClose } from './use-back-to-close'
import { useZoomStage } from './use-zoom-stage'
import { ZoomStage } from './zoom-stage'
import './image-viewer.css'

/*
 * Escape closes the topmost viewer and nothing under it. Mantine's modals and drawers each listen
 * for Escape on the window in the capture phase, in the order they mounted, so a drawer under a
 * viewer would close with it. This listener is registered when the module loads, before any
 * component that renders a viewer can mount its drawer, and stops the event while a viewer is open.
 */
const openViewers: Array<() => void> = []
if (typeof window !== 'undefined')
  window.addEventListener(
    'keydown',
    (event) => {
      const close = openViewers.at(-1)
      if (event.key !== 'Escape' || event.isComposing || !close) return
      event.preventDefault()
      event.stopImmediatePropagation()
      close()
    },
    { capture: true },
  )

const stop = (event: SyntheticEvent) => event.stopPropagation()

export type ImageViewerProps = {
  opened: boolean
  onClose: () => void
  /** The subject's name, the dialog title. */
  title: string
  src: string | null | undefined
  alt: string
  /** The address is on its way (a signed URL). */
  loading?: boolean
  /** There is nothing to show (the address could not be read). */
  unavailable?: boolean
  /** Under the picture: a credit, a short description. */
  caption?: ReactNode
  /** At the foot: what can be done with the picture (change it, remove it). */
  actions?: ReactNode
  /**
   * Where focus goes when the viewer closes from its close button or Escape. By default, the
   * control that was focused when it opened; `false` leaves it to the caller.
   */
  returnFocus?: RefObject<HTMLElement | null> | false
  /** The picture's own size, used until it loads. */
  width?: number
  height?: number
  /** The address failed to load; the caller may offer another one. */
  onError?: (src: string) => void
  zIndex?: number
}

/**
 * RYT-098: one full-screen viewer for every portrait, creature and item picture. A dark curtain
 * (the same in every theme) shows the whole picture, never cropped, under a bar with its name and
 * a close button. A double tap or double click zooms 2× at that point and back; while zoomed a
 * drag pans; two fingers pinch between 1× and 4×. The zoom resets when it closes.
 */
export function ImageViewer({
  opened,
  onClose,
  title,
  src,
  alt,
  loading = false,
  unavailable = false,
  caption,
  actions,
  returnFocus,
  width,
  height,
  onError,
  zIndex = 430,
}: ImageViewerProps) {
  const { t } = useTranslation()
  const reduceMotion = useReducedMotion()

  // Each opening counts, and remembers what had focus before the focus moves into the viewer.
  const [session, setSession] = useState(() => ({
    opened,
    opener: opened ? document.activeElement : null,
    round: 0,
  }))
  if (session.opened !== opened)
    setSession({
      opened,
      opener: opened ? document.activeElement : session.opener,
      round: session.round + 1,
    })

  const stage = useZoomStage({
    opened,
    round: session.round,
    src,
    loading,
    unavailable,
    width,
    height,
  })

  const requestClose = () => {
    onClose()
    if (returnFocus === false) return
    const opener = session.opener
    focusWhenReady(() => {
      const node = returnFocus ? returnFocus.current : opener
      return node instanceof HTMLElement && node.isConnected ? node : null
    })
  }
  // Back closes the viewer like Escape and returns focus to the picture that opened it.
  useBackToClose(opened, requestClose)
  const closeOnEscape = useEffectEvent(requestClose)

  // While open it owns Escape.
  useEffect(() => {
    if (!opened) return
    const entry = () => closeOnEscape()
    openViewers.push(entry)
    return () => {
      openViewers.splice(openViewers.indexOf(entry), 1)
    }
  }, [opened])

  return (
    <Modal.Root
      opened={opened}
      onClose={requestClose}
      fullScreen
      zIndex={zIndex}
      closeOnEscape={false}
      returnFocus={false}
      transitionProps={{ transition: 'fade', duration: reduceMotion ? 0 : 160 }}
      classNames={{
        root: 'image-viewer',
        overlay: 'image-viewer-overlay',
        content: 'image-viewer-content',
        header: 'image-viewer-bar',
        title: 'image-viewer-title user-copy',
      }}
      // The viewer is portalled, but React still bubbles its events to whatever rendered it: a
      // tap inside must not reach a row or tile around the picture. Keys keep bubbling: the focus
      // trap listens on the document.
      onClick={stop}
      onPointerDown={stop}
      onPointerUp={stop}
      onMouseDown={stop}
    >
      <Modal.Overlay />
      <Modal.Content>
        <Modal.Header>
          <Modal.Title>{title}</Modal.Title>
          {stage.showing && (
            <ActionIcon
              className="image-viewer-control"
              variant="subtle"
              size={44}
              radius="xl"
              aria-label={t('viewer.zoom')}
              aria-pressed={stage.zoomed}
              onClick={stage.toggle}
            >
              {stage.zoomed ? (
                <ZoomOut size={22} aria-hidden="true" />
              ) : (
                <ZoomIn size={22} aria-hidden="true" />
              )}
            </ActionIcon>
          )}
          <ActionIcon
            className="image-viewer-control"
            variant="subtle"
            size={44}
            radius="xl"
            data-autofocus
            aria-label={t('viewer.close')}
            onClick={requestClose}
          >
            <X size={24} aria-hidden="true" />
          </ActionIcon>
        </Modal.Header>
        {/* A plain body: Mantine's would make the whole caption and actions the description. */}
        <div className="image-viewer-body">
          <figure className="image-viewer-figure">
            <ZoomStage stage={stage} alt={alt} onError={onError} />
            {caption && <figcaption className="image-viewer-caption">{caption}</figcaption>}
          </figure>
          {actions && <div className="image-viewer-actions">{actions}</div>}
        </div>
      </Modal.Content>
    </Modal.Root>
  )
}
