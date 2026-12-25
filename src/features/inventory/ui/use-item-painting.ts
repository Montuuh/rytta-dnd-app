import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { packImageOptions } from '@/shared/api/pack-images'
import { artUrl, itemPaintingUrl } from '@/shared/ui/art-url'
import { usePackImagePath } from '@/shared/ui/pack-images-context'
import { usePicture } from '@/shared/ui/use-picture'
import { itemImageQuery } from '../api'
import type { ItemCategory } from '../domain/item'

/** A place smaller than this shows the glyph, unless somebody uploaded a picture. */
export const paintedFrom = 32
/** The thumbnails are 96px: they fill this much on a screen of two pixels to one. */
const thumbTo = 56

/**
 * Which picture an item has, the one answer for every place that shows it. In order (owner choice
 * P5 A): the campaign's upload, the pack's picture, the item's own painting (RYT-170, RYT-178) and
 * its category's. RYT-200: each one that cannot load gives way to the next. While a real picture is
 * on its way nothing stands in for it, so no painting flashes first.
 */
export function useItemPainting({
  imagePath,
  basicKey,
  category,
  size,
}: {
  imagePath?: string | null
  /** RYT-172: the pack or storeroom item it came from. */
  basicKey?: string | null
  category?: ItemCategory
  size: number
}) {
  const { state } = useAuth()
  const large = size >= paintedFrom
  const query = useQuery(itemImageQuery(state.user?.id, imagePath))
  const packPath = usePackImagePath('item', !imagePath && large ? basicKey : null)
  const pack = useQuery(packImageOptions(state.user?.id, packPath))
  const photo = query.data ?? pack.data
  // Without a connection the request is paused: nothing is on its way, so the next picture stands.
  const coming = (one: { isPending: boolean; fetchStatus: string }) =>
    one.isPending && one.fetchStatus !== 'paused'
  const waiting = Boolean(imagePath && coming(query)) || Boolean(packPath && coming(pack))
  const painted = large && !waiting
  const detail = size > thumbTo ? 'full' : 'thumb'
  const own = painted ? itemPaintingUrl(basicKey, detail) : null
  const stand =
    painted && category
      ? artUrl(detail === 'full' ? `items/${category}` : `items/thumbs/${category}`)
      : null
  const { src, onError } = usePicture(photo, own, stand)
  const kind: 'photo' | 'painting' | null = !src ? null : src === photo ? 'photo' : 'painting'
  return { src, kind, standIn: src !== null && src === stand, waiting, onError }
}
