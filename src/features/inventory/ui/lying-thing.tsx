import type { ReactNode } from 'react'
import { QuantityTag } from '@/shared/ui/quantity-tag'
import { RarityMark } from '@/shared/ui/rarity-mark'
import type { ItemDefinition } from '../domain/item'
import { isSealed } from '../domain/secrets'
import { ItemThing } from './item-thing'
import './lying-thing.css'

/**
 * What a thing on the wood shows, for the satchel and the stash: its painting, large and without a
 * frame, its name, how many and its rarity. Whoever draws the button around it (`.lying`) names it.
 */
export function LyingThing({
  item,
  image,
  name,
  quantity,
  corner,
  line,
  small = false,
}: {
  item: ItemDefinition
  /** The copy's own picture, over the item's. */
  image?: string | null
  name: string
  /** Left out, nothing says how many. */
  quantity?: number
  /** Something at the other corner of the painting: a face. */
  corner?: ReactNode
  /** Said for a while in the place of the rarity. */
  line?: ReactNode
  /** Too narrow for the word of its rarity: its mark alone, which whoever names the button says. */
  small?: boolean
}) {
  return (
    <>
      <span className="lying-art">
        <ItemThing item={item} image={image} glow />
        {corner}
      </span>
      <span className="lying-name user-copy">{name}</span>
      {quantity !== undefined && <QuantityTag value={quantity} className="lying-quantity" />}
      {line ?? (
        <RarityMark
          rarity={item.rarity}
          sealed={isSealed(item)}
          iconOnly={small || (item.rarity === 'common' && !isSealed(item))}
          className="lying-rarity"
        />
      )}
    </>
  )
}
