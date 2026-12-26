import { useState } from 'react'
import { Loader, Text, VisuallyHidden } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { maxUpscale } from './image-zoom'
import type { ZoomStageState } from './use-zoom-stage'
import './image-viewer.css'

/**
 * The picture of a full-screen viewer, whole and never cropped, with the zoom of `useZoomStage`. Its
 * colours come from the curtain around it (`.image-viewer`).
 */
export function ZoomStage({
  stage,
  alt,
  under,
  onError,
}: {
  stage: ZoomStageState
  alt: string
  /** A small copy already at hand, drawn in its place until the picture comes. */
  under?: string | null
  /** The address failed to load; the caller may offer another one. */
  onError?: (src: string) => void
}) {
  const { t } = useTranslation()
  const { src, natural, zoom } = stage
  const [drawn, setDrawn] = useState<string | null>(null)
  const style = {
    transform: `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.scale})`,
    // A small picture stops at twice its own size, centred, instead of blurring.
    maxWidth: natural.width ? natural.width * maxUpscale : undefined,
    maxHeight: natural.height ? natural.height * maxUpscale : undefined,
  }
  const waiting = Boolean(under) && (stage.loading || (stage.showing && drawn !== src))
  return (
    <div
      {...stage.stageProps}
      className="image-viewer-stage"
      data-zoomed={stage.zoomed || undefined}
      data-moving={stage.moving || undefined}
      aria-busy={(stage.opened && stage.loading) || undefined}
    >
      {waiting && under && (
        <img
          className="image-viewer-picture"
          src={under}
          alt=""
          aria-hidden="true"
          draggable={false}
          style={style}
        />
      )}
      {stage.loading ? (
        <span role="status" className="image-viewer-state">
          <Loader color="var(--viewer-accent)" />
          <VisuallyHidden>{t('viewer.loading')}</VisuallyHidden>
        </span>
      ) : stage.showing && src ? (
        <img
          key={src}
          className="image-viewer-picture"
          src={src}
          alt={alt}
          width={natural.width || undefined}
          height={natural.height || undefined}
          decoding="async"
          draggable={false}
          style={style}
          onLoad={(event) => {
            const image = event.currentTarget
            setDrawn(src)
            if (image.naturalWidth > 0)
              stage.loaded({ width: image.naturalWidth, height: image.naturalHeight })
          }}
          onError={() => {
            stage.failed(src)
            onError?.(src)
          }}
        />
      ) : (
        <Text className="image-viewer-state image-viewer-missing">{t('viewer.unavailable')}</Text>
      )}
    </div>
  )
}
