import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useShowSignals, useTableShow } from '../api'
import { lengthOf } from '../domain/content'
import type { TableShowing } from '../domain/shows'
import { Paper } from './paper'
import { useShownPicture } from './use-shown-picture'
import './table-show.css'

/** Nobody is at this screen to press "Reintentar". */
const retryMs = 15_000
const largest = 1.5

/**
 * RYT-266 (M9): what is for everybody, over the map or the order. The database answers nothing else
 * here, not even to its DM. It says neither who shows it nor who has seen it, marks nothing as opened
 * and has no key: it goes when the DM stops it.
 */
export function TableShow({ campaignId }: { campaignId: string }): ReactNode {
  useShowSignals()
  const show = useTableShow(campaignId).data
  return show ? <OnTable key={show.id} show={show} /> : null
}

function OnTable({ show: { content, picture } }: { show: TableShowing }) {
  const { t } = useTranslation()
  const file = useShownPicture(picture)
  const retry = useEffectEvent(file.retry)
  const { failed } = file
  useEffect(() => {
    if (!failed) return
    const timer = window.setTimeout(() => retry(), retryMs)
    return () => window.clearTimeout(timer)
  }, [failed])

  const room = useRef<HTMLDivElement>(null)
  const src = file.src ?? file.under
  const pictured = Boolean(src) || file.waiting
  useLayoutEffect(() => {
    const box = room.current
    const paper = box?.querySelector<HTMLElement>('.paper')
    if (!box || !paper) return
    // The letters start large, for whoever sits at the far end, and shrink until the whole paper shows,
    // never under the size that reads from a chair.
    const fit = () => {
      box.removeAttribute('data-cut')
      const tall = () => paper.offsetHeight > box.clientHeight
      const set = (scale: number) => box.style.setProperty('--fit-table', String(scale))
      set(1)
      const least = Math.min(1, 16 / parseFloat(getComputedStyle(paper).fontSize))
      let scale = largest
      set(scale)
      while (tall() && scale > least) {
        scale = Math.max(least, scale - 0.04)
        set(scale)
      }
      box.toggleAttribute('data-cut', tall())
    }
    fit()
    let gone = false
    void document.fonts.ready.then(() => !gone && fit())
    const observer = new ResizeObserver(fit)
    observer.observe(box)
    return () => {
      gone = true
      observer.disconnect()
    }
  }, [content, pictured])

  const title = content.kind === 'picture' ? content.title.trim() : ''
  // Without its picture, its title alone; without either there is nothing to cover the map for.
  if (content.kind === 'picture' && file.failed && !title) return null
  return (
    <section
      className="table-show"
      aria-label={t(`showing.kind.${content.kind}`)}
      data-long={('body' in content && lengthOf(content.body) > 900) || undefined}
    >
      <div className="table-show-room" ref={room}>
        {content.kind === 'picture' ? (
          <figure
            className="table-show-frame user-copy"
            style={
              {
                '--ratio': picture ? picture.width / picture.height : 1,
                '--own': `${(picture?.width ?? 0) * 2}px`,
                '--lines': Math.min(4, Math.ceil(lengthOf(title) / 34)),
              } as CSSProperties
            }
          >
            {!file.failed && (
              <div className="table-show-picture">
                {file.under && <img src={file.under} alt="" />}
                {file.src && (
                  <img
                    src={file.src}
                    alt={content.alt.trim() || title || t('showing.kind.picture')}
                    onError={file.onError}
                  />
                )}
              </div>
            )}
            {title && <figcaption>{title}</figcaption>}
          </figure>
        ) : (
          <Paper
            content={content}
            src={src}
            ratio={picture ? picture.width / picture.height : undefined}
            waiting={file.waiting}
            onPictureError={file.onError}
            size="table"
          />
        )}
      </div>
    </section>
  )
}
