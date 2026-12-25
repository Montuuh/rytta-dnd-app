import { useTranslation } from 'react-i18next'
import { ViewerButton } from '@/shared/ui/picture-window'
import type { ItemCategory } from '../domain/item'
import { itemIcons } from './icons'
import { categoryGlyphs, categoryIcons } from './item-visuals'
import { useItemPainting } from './use-item-painting'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import './item-icon.css'

/**
 * An item's picture, or its icon without one. RYT-098: a viewable picture (with the item's `name`)
 * is its own button that opens the viewer; the icon fallback never is. `frame` wraps either in the
 * caller's frame class, which becomes the button itself when the picture opens the viewer.
 */
export function ItemIcon({
  icon,
  size = 28,
  imagePath,
  viewable = false,
  name,
  frame,
  category,
  basicKey,
}: {
  icon: string
  size?: number
  imagePath?: string | null
  /** Only outside another control, and with the item's name. */
  viewable?: boolean
  name?: string
  frame?: string
  /** Without a picture, a tile of 32px or more shows this category's painting; smaller keeps the glyph. */
  category?: ItemCategory
  /** RYT-172: the pack item it came from; its pack picture shows when the DM uploaded none. */
  basicKey?: string | null
}) {
  const { t } = useTranslation()
  // An item that kept its category's icon is drawn as the category is.
  const Icon =
    category && icon === categoryIcons[category]
      ? categoryGlyphs[category]
      : (itemIcons[icon] ?? ChestGlyph)
  const picture = useItemPainting({ imagePath, basicKey, category, size })
  const src = picture.kind === 'photo' ? picture.src : null
  const painting = picture.kind === 'painting' ? picture.src : null
  const image = src ? (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      style={{ objectFit: 'contain' }}
      onError={picture.onError}
    />
  ) : painting ? (
    <img
      src={painting}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className="item-art"
      onError={picture.onError}
    />
  ) : (
    <Icon size={size < 30 ? size + 2 : size} aria-hidden="true" />
  )
  if (viewable && name && src)
    return (
      <ViewerButton
        src={src}
        title={name}
        alt={t('viewer.alt', { name })}
        label={t('viewer.open', { name })}
        className={frame ? `item-image-open ${frame}` : 'item-image-open'}
      >
        {image}
      </ViewerButton>
    )
  return frame ? (
    <span className={painting ? `${frame} has-art` : frame} aria-hidden="true">
      {image}
    </span>
  ) : (
    image
  )
}
