import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import type { ItemCategory } from '../domain/item'
import { itemIcons } from './icons'
import { categoryGlyphs, categoryIcons } from './item-visuals'

/** An item without a picture. One that kept its category's icon is drawn as the category is. */
export function ItemGlyph({
  icon,
  category,
  size,
}: {
  icon: string
  category?: ItemCategory
  size?: number
}) {
  const Glyph =
    category && icon === categoryIcons[category]
      ? categoryGlyphs[category]
      : (itemIcons[icon] ?? ChestGlyph)
  return <Glyph size={size} aria-hidden="true" />
}
