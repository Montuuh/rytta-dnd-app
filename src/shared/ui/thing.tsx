import type { CSSProperties, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { leanOf } from './leaning-paintings'
import { ViewerButton } from './picture-window'
import type { RarityKey } from './rarity'
import './rarity-mark.css'
import './thing.css'

/** What there is to show of a thing. Whoever knows the item decides which. */
export type ThingImage =
  | {
      /** One of the application's paintings: a thing on a dark ground, which melts away. */
      kind: 'painting'
      src: string
      /** A category's painting instead of its own: it fills more of its square. */
      standIn?: boolean
      onError?: () => void
    }
  /** A picture somebody uploaded, or a pack's: any ground, so it is shown whole, as a print. */
  | { kind: 'photo'; src: string; onError?: () => void }

/**
 * A thing as it lies on a table, without a frame: on `.wood` in every theme and on the page of a dark
 * one. On a light page a painting keeps its dark ground, as a small print. From 32 px to 160; without
 * a `size` it takes `--thing-size` from the CSS around it. It is decoration: its owner says the name.
 */
export function Thing({
  image,
  glyph,
  size,
  print = false,
  glow,
  viewable,
  corner,
  className,
}: {
  image: ThingImage | null
  /** Only for a thing without any picture. */
  glyph?: ReactNode
  size?: number
  /** Keeps the painting's own ground also where it could melt: beside a face, over another picture. */
  print?: boolean
  /** The light of its rarity on the ground under it. Common things have none. */
  glow?: RarityKey
  /** Its name: an uploaded picture is then a button that opens it large. Not inside a control. */
  viewable?: string
  /** A mark over its corner. */
  corner?: ReactNode
  className?: string
}) {
  const { t } = useTranslation()
  const lean = image?.kind === 'painting' && !image.standIn ? leanOf(image.src) : null
  const picture = image && (
    <img
      className={image.kind === 'painting' ? 'thing-painting' : 'thing-photo'}
      data-stand-in={(image.kind === 'painting' && image.standIn) || undefined}
      data-lean={lean ?? undefined}
      src={image.src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={image.onError}
    />
  )
  return (
    <span
      className={className ? `thing ${className}` : 'thing'}
      style={size === undefined ? undefined : ({ '--thing-size': `${size}px` } as CSSProperties)}
      data-small={(size !== undefined && size <= 56) || undefined}
      data-print={print || undefined}
      data-rarity={glow && glow !== 'common' ? glow : undefined}
    >
      {image?.kind === 'photo' && viewable ? (
        <ViewerButton
          src={image.src}
          title={viewable}
          alt={t('viewer.alt', { name: viewable })}
          label={t('viewer.open', { name: viewable })}
          className="thing-open"
        >
          {picture}
        </ViewerButton>
      ) : (
        (picture ?? glyph)
      )}
      {corner}
    </span>
  )
}
