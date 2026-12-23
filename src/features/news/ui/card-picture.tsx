import { ItemIcon, type ItemCategory } from '@/features/inventory'
import { artUrl, itemPaintingUrl } from '@/shared/ui/art-url'
import { usePackImagePath } from '@/shared/ui/pack-images-context'
import { usePicture } from '@/shared/ui/use-picture'

type Pictured = {
  icon: string
  category: ItemCategory
  basic_key?: string | null
  image_path?: string | null
}

/**
 * A thing on the card's wood. The application's paintings (`img.item-art`) have a dark ground and
 * melt into it, at their full size; an uploaded picture, or a pack's, lies there whole.
 */
export function CardPicture({ item, size }: { item: Pictured; size: number }) {
  const pack = usePackImagePath('item', item.image_path ? null : item.basic_key)
  const own = !item.image_path && !pack
  const painting = usePicture(
    own ? itemPaintingUrl(item.basic_key, 'full') : null,
    own ? artUrl(`items/${item.category}`) : null,
  )
  return painting.src ? (
    <Painting src={painting.src} onError={painting.onError} size={size} />
  ) : (
    <ItemIcon
      icon={item.icon}
      imagePath={item.image_path}
      category={item.category}
      basicKey={item.basic_key}
      size={size}
      frame="nw-loot-print"
    />
  )
}

/** The painted pouch that stands for the gold. */
export function CardPurse({ size }: { size: number }) {
  const painting = usePicture(itemPaintingUrl('pouch', 'full'), artUrl('items/treasure'))
  return painting.src ? (
    <Painting src={painting.src} onError={painting.onError} size={size} />
  ) : null
}

function Painting({ src, size, onError }: { src: string; size: number; onError: () => void }) {
  return (
    <img
      className="item-art"
      src={src}
      alt=""
      width={size}
      height={size}
      decoding="async"
      draggable={false}
      onError={onError}
    />
  )
}
