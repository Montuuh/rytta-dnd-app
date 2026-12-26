import { useQuery } from '@tanstack/react-query'
import { creatureArtQuery, creatureArtUrl } from '@/features/bestiary'
import { isPackImagePath, packImageOptions } from '@/shared/api/pack-images'
import { ItemMedia } from '@/shared/ui/kit/item'
import { paintingUrl } from '@/shared/lib/paintings'
import { artUrl, itemPaintingUrl } from '@/shared/ui/art-url'
import { usePicture } from '@/shared/ui/use-picture'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import { DragonGlyph } from '@/shared/ui/glyphs/drawings/dragon'
import { HelmGlyph } from '@/shared/ui/glyphs/drawings/helm'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'
import { WandGlyph } from '@/shared/ui/glyphs/drawings/wand'

// The classes the app has a painted emblem for. Kept here: importing the characters feature
// from this panel closes an import cycle through campaigns and inventory.
const paintedClasses = new Set([
  'barbarian',
  'bard',
  'cleric',
  'druid',
  'fighter',
  'monk',
  'paladin',
  'ranger',
  'rogue',
  'sorcerer',
  'warlock',
  'wizard',
])

const glyph = {
  creature: DragonGlyph,
  spell: WandGlyph,
  class: HelmGlyph,
  item: ChestGlyph,
} as const

/**
 * RYT-184: the picture beside an entry: its own (published with the pack), else the app's painting
 * of an SRD creature, class or item (RYT-178), or of the item's category, else a glyph. Decorative.
 */
export function EntryThumb({
  entry,
  userId,
}: {
  entry: { kind: string; key: string; index: Record<string, unknown> }
  userId: string | undefined
}) {
  const own = isPackImagePath(entry.index.image) ? entry.index.image : null
  const signed = useQuery(packImageOptions(userId, own))
  const credits = useQuery({ ...creatureArtQuery(), enabled: entry.kind === 'creature' })
  const srd = !entry.key.includes('--')
  let painting: string | null = null
  if (entry.kind === 'creature' && srd && credits.data?.[entry.key])
    painting = creatureArtUrl(entry.key, 'thumb')
  else if (entry.kind === 'class' && srd && paintedClasses.has(entry.key))
    painting = paintingUrl(`classes/thumbs/${entry.key}`)
  else if (entry.kind === 'item' && srd) painting = itemPaintingUrl(entry.key)
  const category =
    entry.kind === 'item' && typeof entry.index.category === 'string'
      ? artUrl(`items/thumbs/${entry.index.category}`)
      : null
  // RYT-200: a picture that cannot load gives way to the next one, and the glyph closes the chain.
  // While its own picture is being signed nothing shows, so the painting never flashes first.
  const waiting = Boolean(own) && signed.isPending
  const picture = usePicture(...(waiting ? [] : [signed.data, painting, category]))
  const Glyph = (glyph as Record<string, typeof ScrollGlyph>)[entry.kind] ?? ScrollGlyph
  return (
    <ItemMedia
      variant="image"
      aria-hidden="true"
      className="tw:size-11 tw:rounded-sm tw:border tw:border-border tw:bg-muted tw:text-muted-foreground"
    >
      {picture.src ? (
        <img
          src={picture.src}
          alt=""
          width={44}
          height={44}
          loading="lazy"
          decoding="async"
          onError={picture.onError}
        />
      ) : (
        <Glyph className="tw:size-5" aria-hidden="true" />
      )}
    </ItemMedia>
  )
}
