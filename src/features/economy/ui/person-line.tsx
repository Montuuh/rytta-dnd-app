import type { ReactNode } from 'react'
import { PartyFace } from '@/features/characters'
import { useCampaignPortraits } from '@/features/inventory'
import './sheet.css'

/** Who gets or gives gold: their face, their name and their purse. The name says who, so the face is
 * not read. */
export function PersonLine({
  campaignId,
  person,
  short,
  children,
}: {
  campaignId: string
  person: { id: string; name: string }
  /** The purse does not reach. */
  short?: boolean
  /** What is in their purse, or will be. */
  children: ReactNode
}) {
  const portraits = useCampaignPortraits(campaignId)
  return (
    <span className="eco-person-line">
      <span className="eco-person-face" aria-hidden="true">
        <PartyFace
          campaignId={campaignId}
          characterId={person.id}
          name={person.name}
          path={portraits.get(person.id)}
          size={36}
        />
      </span>
      <span className="eco-person-words">
        <span className="eco-person-name user-copy">{person.name}</span>
        <span className="eco-person-purse tabular" data-short={short || undefined}>
          {children}
        </span>
      </span>
    </span>
  )
}
