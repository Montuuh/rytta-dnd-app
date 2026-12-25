import { useState } from 'react'
import { artUrl } from '@/shared/ui/art-url'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { usePicture } from '@/shared/ui/use-picture'
import type { CampaignCover } from '../domain/campaign'
import { MapGlyph } from '@/shared/ui/glyphs/drawings/map'
import './campaign-cover.css'

/**
 * A campaign's cover inside a box that already has its size: a skeleton until the painting is
 * there, then a short fade; a map on the theme's raised surface when it cannot load. Decorative:
 * the campaign's name is always beside it.
 */
export function CampaignCoverArt({
  cover,
  lazy = false,
}: {
  cover: CampaignCover
  lazy?: boolean
}) {
  const { src, onError } = usePicture(artUrl(`covers/${cover}`))
  const [loaded, setLoaded] = useState<string | null>(null)
  if (!src)
    return (
      <span className="campaign-cover-lost" aria-hidden="true">
        <MapGlyph size={40} strokeWidth={1.5} />
      </span>
    )
  const ready = loaded === src
  return (
    <>
      {!ready && <Skeleton className="campaign-cover-wait tw:rounded-none" aria-hidden="true" />}
      <img
        className="campaign-cover-art"
        data-ready={ready || undefined}
        src={src}
        alt=""
        aria-hidden="true"
        loading={lazy ? 'lazy' : undefined}
        decoding="async"
        draggable={false}
        onLoad={() => setLoaded(src)}
        onError={onError}
      />
    </>
  )
}
