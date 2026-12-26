import type { ComponentProps } from 'react'
import { CharacterPortrait } from '@/features/inventory'
import { useFaceEmblems } from './class-emblem'

/** RYT-269: the face of somebody of the party for a screen that knows them by id alone. */
export function PartyFace(props: Omit<ComponentProps<typeof CharacterPortrait>, 'emblem'>) {
  const emblemOf = useFaceEmblems(props.campaignId)
  return <CharacterPortrait {...props} emblem={emblemOf(props.characterId)} />
}
