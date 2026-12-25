import type { ReactNode, Ref } from 'react'
import { UnstyledButton } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { LyingThing } from '@/features/inventory'
import { thingName, type Thing } from '../domain/things'

/** From this many things on, looking for one needs a field. */
export const searchFrom = 25

/** One thing on the wood: its painting, its name, how many and, for a while, who took from it. */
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
  const line = recent && <span className="stash-thing-recent user-copy">{recent}</span>
  if (!onOpen)
    return (
      <span className="lying stash-thing stash-thing-gone" aria-hidden="true">
        <LyingThing
          item={thing.definition}
          image={thing.image_path}
          name={name}
          corner={face}
          line={line}
        />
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
      className="lying stash-thing"
      data-thing={thing.key}
      aria-label={recent ? `${label}. ${recent}` : label}
      onClick={onOpen}
    >
      <LyingThing
        item={thing.definition}
        image={thing.image_path}
        name={name}
        quantity={thing.quantity}
        corner={face}
        line={line}
      />
    </UnstyledButton>
  )
}
