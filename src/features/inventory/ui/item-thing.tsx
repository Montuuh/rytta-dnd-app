import { Thing } from '@/shared/ui/thing'
import type { ItemDefinition } from '../domain/item'
import { isSealed, pictureKey } from '../domain/secrets'
import { ItemGlyph } from './item-glyph'
import { Seal } from './seal'
import { useItemPainting } from './use-item-painting'

type Pictured = Pick<ItemDefinition, 'icon' | 'category' | 'basic_key' | 'image_path'> &
  Partial<Pick<ItemDefinition, 'properties' | 'slot_kind'>>

/**
 * An item lying on wood or on the page, without a frame: the picture `ItemIcon` would show, drawn by
 * the shared `Thing`. Without `size` it is as large as `--thing-size` around it says.
 */
export function ItemThing({
  item,
  image,
  size,
  glow,
  print,
  viewable,
  className,
}: {
  item: Pictured & Partial<Pick<ItemDefinition, 'rarity'>>
  /** The copy's own picture, over the item's. */
  image?: string | null
  size?: number
  /** The light of its rarity under it. */
  glow?: boolean
  /** Keeps the painting's own dark ground, as a small print. */
  print?: boolean
  /** Its name: an uploaded picture is then a button that opens it large. Not inside a control. */
  viewable?: string
  className?: string
}) {
  const { src, kind, standIn, waiting, onError } = useItemPainting({
    imagePath: image ?? item.image_path,
    basicKey: pictureKey(item),
    category: item.category,
    size: size ?? 104,
  })
  return (
    <Thing
      image={
        !src || !kind
          ? null
          : kind === 'photo'
            ? { kind, src, onError }
            : { kind, src, standIn, onError }
      }
      glyph={waiting ? undefined : <ItemGlyph icon={item.icon} category={item.category} />}
      size={size}
      glow={glow ? item.rarity : undefined}
      print={print}
      viewable={viewable}
      corner={isSealed(item) ? <Seal /> : undefined}
      className={className}
    />
  )
}
