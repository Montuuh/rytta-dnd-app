import type { ReactNode } from 'react'
import { useClassEmblemOf } from '@/features/characters'
import { CharacterPortrait, useCampaignPortraits } from '@/features/inventory'

/** A character's face; the name beside it says who, so it is not read twice. */
export function Face({
  campaignId,
  person,
  size,
  children,
}: {
  campaignId: string
  person: { character_id: string; name: string; class_key?: string | null }
  size: number
  children?: ReactNode
}) {
  const portraits = useCampaignPortraits(campaignId)
  const emblemOf = useClassEmblemOf()
  return (
    <span className="stash-face" aria-hidden="true">
      <CharacterPortrait
        campaignId={campaignId}
        characterId={person.character_id}
        name={person.name}
        path={portraits.get(person.character_id) ?? null}
        size={size}
        emblem={emblemOf(person.class_key)}
      />
      {children}
    </span>
  )
}

/** The name under a face, smaller when one of its words would not fit its column. */
export function PersonName({ children }: { children: string }) {
  const long = children.split(/\s+/).some((word) => word.length > 9)
  return (
    <span className="stash-person-name user-copy" data-long={long || undefined} title={children}>
      {children}
    </span>
  )
}

/** The DM has no character: the first letter of what they are called. */
export function DmFace({ name, size }: { name: string; size: number }) {
  return (
    <span
      className="stash-face stash-face-dm"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <span className="portrait-initials" data-letters={[...name][0]?.toUpperCase()} />
    </span>
  )
}
