import { useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Button, Loader, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { Maximize2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from './focus-when-ready'
import { ImageViewer } from './image-viewer'
import { Modal } from './overlays'
import { useEscapeFirst } from './use-escape-first'
import './picture-window.css'

/**
 * RYT-226, RYT-230: a picture in a window over the page, in the app's own theme and never the whole
 * screen: the page stays in sight around it on phones too. The picture is as large as the window
 * allows; under it, what the caller adds (a credit), then what can be done with it and Enlarge,
 * which opens the full-screen zoom viewer (RYT-098). The window mounts open and unmounts as it
 * closes, so it gives focus back itself: to `returnFocus`, or to what had focus when it opened;
 * `returnFocus={false}` leaves it to the caller.
 */
export function PictureWindow({
  title,
  subtitle,
  src,
  alt,
  loading = false,
  empty,
  width,
  height,
  onError,
  children,
  notice,
  actions,
  returnFocus,
  onClose,
  className,
}: {
  title: string
  /** Under the title: what the subject is. */
  subtitle?: string
  src: string | null | undefined
  alt: string
  loading?: boolean
  /** Where there is no picture: what stands in its place (a monogram, a note). */
  empty?: ReactNode
  /** The picture's own size, for the zoom viewer until it loads. */
  width?: number
  height?: number
  /** The address failed to load; the caller may offer another one. */
  onError?: (src: string) => void
  /** Under the picture: a credit, a note. */
  children?: ReactNode
  /** A line laid over the foot of the picture (a question, a failure): the actions never move. */
  notice?: ReactNode
  /** What can be done with the picture, before Enlarge. */
  actions?: ReactNode
  returnFocus?: RefObject<HTMLElement | null> | false
  onClose: () => void
  className?: string
}) {
  const { t } = useTranslation()
  const [broken, setBroken] = useState<string | null>(null)
  const [full, setFull] = useState(false)
  const [opener] = useState(() => document.activeElement)
  const close = () => {
    onClose()
    if (returnFocus === false) return
    focusWhenReady(() => {
      const node = returnFocus?.current ?? opener
      return node instanceof HTMLElement && node.isConnected ? node : null
    })
  }
  // Over a panel (the rest at the fire, a creature window) Escape closes this window alone; the
  // full-screen viewer, while open, takes Escape first.
  useEscapeFirst(!full, close)
  const showing = Boolean(src) && !loading && broken !== src
  const fail = () => {
    if (!src) return
    setBroken(src)
    onError?.(src)
  }
  return (
    <>
      <Modal
        opened
        onClose={close}
        returnFocus={false}
        centered
        size="30rem"
        zIndex={430}
        title={
          <span className="art-window-title">
            <span className="art-window-name">{title}</span>
            {subtitle && <span className="art-window-subtitle">{subtitle}</span>}
          </span>
        }
        classNames={{ content: `art-window ${className ?? ''}`, body: 'art-window-body' }}
        closeButtonProps={{ 'aria-label': t('viewer.close'), size: 44 }}
      >
        <div className="art-window-stage" data-empty={(!showing && !loading) || undefined}>
          {loading ? (
            <Loader aria-label={t('viewer.loading')} />
          ) : showing ? (
            // The picture opens the zoom viewer too; Enlarge is the keyboard's way.
            <UnstyledButton
              className="art-window-picture"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => setFull(true)}
            >
              <img src={src ?? undefined} alt="" onError={fail} />
            </UnstyledButton>
          ) : (
            (empty ?? <span className="art-window-empty">{t('viewer.unavailable')}</span>)
          )}
          {showing && <VisuallyHidden>{alt}</VisuallyHidden>}
          {notice && <div className="art-window-notice">{notice}</div>}
        </div>
        {children}
        <div className="art-window-actions">
          {actions}
          {showing && (
            <Button
              variant="subtle"
              className="art-window-full"
              leftSection={<Maximize2 size={16} aria-hidden="true" />}
              onClick={() => setFull(true)}
            >
              {t('viewer.enlarge')}
            </Button>
          )}
        </div>
      </Modal>
      <ImageViewer
        opened={full}
        onClose={() => setFull(false)}
        title={title}
        src={src}
        alt={alt}
        width={width}
        height={height}
        onError={fail}
        zIndex={450}
      />
    </>
  )
}

/**
 * A picture that opens the viewer: the button around it (sized and styled by `className`, at least
 * 44px) and the viewer it opens, which gives focus back to it. Never inside another control.
 */
export function ViewerButton({
  src,
  title,
  alt,
  label,
  className,
  style,
  children,
}: {
  src: string
  /** The subject's name, the viewer's title. */
  title: string
  alt: string
  /** The button's accessible name ("View the image of …"). */
  label: string
  className?: string
  /** Sizing that must hold before the picture loads, or when it does not. */
  style?: CSSProperties
  children: ReactNode
}) {
  const [viewing, setViewing] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={opener}
        type="button"
        className={className}
        style={style}
        aria-haspopup="dialog"
        aria-label={label}
        onClick={() => setViewing(true)}
      >
        {children}
      </button>
      {viewing && (
        <PictureWindow
          onClose={() => setViewing(false)}
          title={title}
          src={src}
          alt={alt}
          returnFocus={opener}
        />
      )}
    </>
  )
}
