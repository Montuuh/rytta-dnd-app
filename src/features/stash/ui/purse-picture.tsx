import { artUrl, itemPaintingUrl } from '@/shared/ui/art-url'
import { Thing } from '@/shared/ui/thing'
import { usePicture } from '@/shared/ui/use-picture'

/** The painted pouch that stands for the gold. */
export function PursePicture() {
  const own = itemPaintingUrl('pouch', 'full')
  const { src, onError } = usePicture(own, artUrl('items/treasure'))
  return <Thing image={src ? { kind: 'painting', src, standIn: src !== own, onError } : null} />
}
