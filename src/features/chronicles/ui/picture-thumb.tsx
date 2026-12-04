import type { CSSProperties, Ref } from 'react'
import { Loader, Text, VisuallyHidden } from '@mantine/core'
import { ImageOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { usePicture } from '@/shared/ui/use-picture'
import { usePictureUrl } from '../album-api'

/**
 * One album file through a signed link; while it loads or when it fails the box stays, empty.
 * With `status` (the viewer) it shows a loader and then one sentence when the file cannot be read.
 */
export function PictureImage({
  path,
  alt,
  className,
  eager,
  status,
  style,
  imageRef,
}: {
  path: string
  alt: string
  className?: string
  eager?: boolean
  status?: boolean
  style?: CSSProperties
  imageRef?: Ref<HTMLImageElement>
}) {
  const { t } = useTranslation()
  const url = usePictureUrl(path)
  const { src, onError } = usePicture(url.data)
  if (src)
    return (
      <img
        ref={imageRef}
        className={className}
        src={src}
        alt={alt}
        onError={onError}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        draggable={false}
        style={style}
      />
    )
  const missing = url.isError || (!url.isPending && !src)
  if (status)
    return missing ? (
      <Text className="chr-viewer-state">{t('viewer.unavailable')}</Text>
    ) : (
      <span role="status" className="chr-viewer-state">
        <Loader color="var(--app-accent)" />
        <VisuallyHidden>{t('viewer.loading')}</VisuallyHidden>
      </span>
    )
  return (
    <span
      className={`chr-pic-missing ${className ?? ''}`}
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
    >
      {missing && <ImageOff size={20} aria-hidden="true" />}
    </span>
  )
}
