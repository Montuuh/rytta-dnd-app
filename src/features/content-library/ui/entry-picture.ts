import { useQuery } from '@tanstack/react-query'
import { creatureArtQuery, creatureArtUrl } from '@/features/bestiary'
import { classEmblem } from '@/shared/lib/class-emblem'
import { artUrl, itemPaintingUrl } from '@/shared/ui/art-url'
import { indexOf } from '../domain/forms'
import type { EntryInput } from '../domain/library'

/** RYT-172: the kinds whose entries carry a picture (owner choice P1 A). */
// Subclasses are drawn nowhere in the app, so they take no picture of their own.
export const pictureKinds = ['creature', 'item', 'class'] as const
export const hasPicture = (kind: string) => (pictureKinds as readonly string[]).includes(kind)

export type PictureOrigin = 'pack' | 'app' | 'category' | 'none'

/**
 * Where an entry's picture comes from when it carries none: the app's painting of an SRD
 * creature, class or item, or an item's category painting. Pack entries (`--` in the key) have none.
 */
export function useAppPicture(entry: EntryInput, size: 'thumb' | 'full' = 'thumb') {
  const credits = useQuery({ ...creatureArtQuery(), enabled: entry.kind === 'creature' })
  const srd = !entry.key.includes('--')
  const category = indexOf(entry.data).category
  // RYT-200: an item painting that cannot load gives way to its category's.
  const categoryPainting =
    entry.kind === 'item' && typeof category === 'string'
      ? artUrl(`items/thumbs/${category}`)
      : null
  if (entry.kind === 'creature' && srd && credits.data?.[entry.key])
    return picture(creatureArtUrl(entry.key, size), 'app')
  if (entry.kind === 'class' && srd) {
    const emblem = classEmblem(entry.key)
    if (emblem) return picture(size === 'thumb' ? emblem.thumb : emblem.full, 'app')
  }
  const painting = entry.kind === 'item' && srd ? itemPaintingUrl(entry.key, size) : null
  if (painting) return picture(painting, 'app', categoryPainting)
  if (categoryPainting) return picture(categoryPainting, 'category')
  return picture(null, 'none')
}

/** The picture's origin and every address to try in order: the picture, then its stand-in. */
const picture = (src: string | null, origin: PictureOrigin, next: string | null = null) => ({
  origin,
  chain: [src, next],
})
