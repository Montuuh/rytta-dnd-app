import type { ReactNode, Ref } from 'react'
import { UnstyledButton } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { thingName, type Thing } from '../domain/things'
import { ThingPicture } from './thing-picture'

/** From this many things on, looking for one needs a field. */
export const searchFrom = 25

/** One thing on the wood: its painting, how many, its name and, for a while, who took from it. */
export function ThingTile({
  thing,
  recent,
  face,
  ref,
  onOpen,
}: {
  thing: Thing
  recent?: string
  face?: ReactNode
  ref?: Ref<HTMLButtonElement>
  /** Without it the thing has just gone, and only its place is left. */
  onOpen?: () => void
}) {
  const { t, i18n } = useTranslation()
  const name = thingName(thing, i18n.language)
  if (!onOpen)
    return (
      <span className="stash-thing stash-thing-gone" aria-hidden="true">
        <span className="stash-thing-art">
          <ThingPicture item={thing.definition} image={thing.image_path} size={112} />
          {face}
        </span>
        <span className="stash-thing-name user-copy">{name}</span>
        {recent && <span className="stash-thing-recent user-copy">{recent}</span>}
      </span>
    )
  const label = t('inventory.tileLabel', {
    name,
    quantity: thing.quantity,
    rarity: t(`inventory.rarity.${thing.definition.rarity}`),
  })
  return (
    <UnstyledButton
      ref={ref}
      className="stash-thing"
      data-thing={thing.key}
      aria-label={recent ? `${label}. ${recent}` : label}
      onClick={onOpen}
    >
      <span className="stash-thing-art">
        <ThingPicture item={thing.definition} image={thing.image_path} size={112} />
        {face}
      </span>
      <span className="stash-thing-name user-copy">{name}</span>
      {thing.quantity > 1 && <span className="stash-seal">{thing.quantity}</span>}
      {recent && <span className="stash-thing-recent user-copy">{recent}</span>}
    </UnstyledButton>
  )
}
