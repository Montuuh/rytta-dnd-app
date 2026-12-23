import { ItemIcon, type ItemDefinition } from '@/features/inventory'
import { artUrl, itemPaintingUrl } from '@/shared/ui/art-url'
import { usePackImagePath } from '@/shared/ui/pack-images-context'
import { usePicture } from '@/shared/ui/use-picture'

type Pictured = Pick<ItemDefinition, 'icon' | 'category' | 'basic_key' | 'image_path'>

/**
 * How a thing lies on the wood. The application's own paintings (`img.item-art`) have a dark ground
 * and melt into it; here they come at their full size, since a tile is larger than their thumbnail.
 * A picture somebody uploaded, or a pack's, may have any ground: it lies there whole, as a print.
 */
export function ThingPicture({
  item,
  image,
  size,
  viewable,
}: {
  item: Pictured
  /** The copy's own picture, over the item's. */
  image?: string | null
  size: number
  /** The name of the thing: an uploaded picture is then a button that opens it large. */
  viewable?: string
}) {
  const uploaded = image ?? item.image_path ?? null
  const pack = usePackImagePath('item', uploaded ? null : item.basic_key)
  const own = !uploaded && !pack
  const itsOwn = own ? itemPaintingUrl(item.basic_key, 'full') : null
  const painting = usePicture(itsOwn, own ? artUrl(`items/${item.category}`) : null)
  return (
    <span
      className="stash-picture"
      data-stand-in={painting.src && painting.src !== itsOwn ? '' : undefined}
    >
      {painting.src ? (
        <img
          className="item-art"
          src={painting.src}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={painting.onError}
        />
      ) : (
        <ItemIcon
          icon={item.icon}
          imagePath={uploaded}
          category={item.category}
          basicKey={item.basic_key}
          size={size}
          viewable={viewable !== undefined}
          name={viewable}
        />
      )}
    </span>
  )
}

/** The painted pouch that stands for the gold. */
export function PursePicture({ size }: { size: number }) {
  const painting = usePicture(itemPaintingUrl('pouch', 'full'), artUrl('items/treasure'))
  return (
    <span className="stash-picture" aria-hidden="true">
      {painting.src && (
        <img
          className="item-art"
          src={painting.src}
          alt=""
          width={size}
          height={size}
          decoding="async"
          draggable={false}
          onError={painting.onError}
        />
      )}
    </span>
  )
}
