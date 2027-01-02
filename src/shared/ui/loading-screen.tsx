import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isOpening, openingShape, type BootShape } from '@/shared/lib/boot-shape'
import { artUrl } from './art-url'
import { PageBlocks, PageFrame } from './page-frame'
import './page-frame.css'

/** After this long without the app opening, the screen offers a way out. */
const STALLED_AFTER_MS = 8000

/** While the app opens it counts from when the page was asked for: the files that say so take their own time. */
function useStalled() {
  // One loading screen follows another as the app opens: what was said already stands.
  const [stalled, setStalled] = useState(() => isOpening() && performance.now() >= STALLED_AFTER_MS)
  useEffect(() => {
    const waited = isOpening() ? performance.now() : 0
    const timer = window.setTimeout(() => setStalled(true), STALLED_AFTER_MS - waited)
    return () => window.clearTimeout(timer)
  }, [])
  return stalled
}

/** The one announcement: heard only while the shape is drawn, in words once it takes too long. */
function WaitStatus({ stalled, seen }: { stalled: boolean; seen: boolean }) {
  const { t } = useTranslation()
  return (
    <p role="status" className={seen ? 'loading-words' : 'visually-hidden'}>
      {stalled ? t('common.loadingSlow') : t('common.loading')}
    </p>
  )
}

/** Plain elements: before the router exists there is no link of its own. */
function WaysOut() {
  const { t } = useTranslation()
  return (
    <div className="fatal-error-actions">
      <button type="button" className="btn btn-metal" onClick={() => window.location.reload()}>
        {t('error.reload')}
      </button>
      <a className="btn btn-leather" href={import.meta.env.BASE_URL}>
        {t('error.home')}
      </a>
    </div>
  )
}

/**
 * The whole screen while the app opens. It goes on with what the static markup of index.html
 * already shows (`openingShape`), so nothing moves between them.
 */
export function LoadingScreen({ shape = openingShape() }: { shape?: BootShape }) {
  const { t } = useTranslation()
  const stalled = useStalled()
  useEffect(() => {
    // Restore the page's own title when the screen goes away (it can show inside a loaded shell).
    const previous = document.title
    document.title = `${t('common.loading')} · Rytta`
    return () => {
      if (document.title === `${t('common.loading')} · Rytta`) document.title = previous
    }
  }, [t])
  if (shape !== 'compass')
    return (
      <PageFrame
        shape={shape}
        title={t('hub.title')}
        emblem={artUrl('brand/emblem')}
        status={<WaitStatus stalled={stalled} seen={stalled} />}
      >
        {stalled ? <WaysOut /> : undefined}
      </PageFrame>
    )
  return (
    <div className="loading-screen">
      <img
        className="loading-emblem"
        src={artUrl('brand/emblem')}
        alt=""
        width={72}
        height={72}
        draggable={false}
      />
      <WaitStatus stalled={stalled} seen />
      {stalled && <WaysOut />}
    </div>
  )
}

/** A page whose part is still loading, inside the app's own frame. */
export function LoadingPage() {
  const stalled = useStalled()
  return (
    <>
      <WaitStatus stalled={stalled} seen={stalled} />
      {stalled ? <WaysOut /> : <PageBlocks />}
    </>
  )
}
