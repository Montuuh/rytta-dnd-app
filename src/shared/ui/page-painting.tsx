import { usePicture } from './use-picture'
import './empty-page.css'

/**
 * RYT-269: a painting across the page, which melts into the ground under the words that rest on its
 * foot. Its box has its size before the picture, and keeps it when the file is lost.
 */
export function PagePainting({
  src,
  className = '',
}: {
  src: string | null | undefined
  className?: string
}) {
  const picture = usePicture(src)
  return (
    <div className={`page-painting ${className}`}>
      {picture.src && (
        <img
          src={picture.src}
          alt=""
          decoding="async"
          draggable={false}
          onError={picture.onError}
        />
      )}
    </div>
  )
}
