import { RarityMark } from '@/shared/ui/rarity-mark'
import type { Rarity } from '../domain/item'
import './item-note.css'

/**
 * The quiet line under an item's name in a list: its rarity, then its category, weight and the rest.
 * Where there is no room (`.item-note` in a narrow container) the stone stays and its word goes.
 */
export function ItemNote({
  rarity,
  sealed,
  parts,
  className,
}: {
  rarity?: Rarity
  /** RYT-293: nobody has identified it, and that is said in place of how rare it is. */
  sealed?: boolean
  parts: readonly (string | null | undefined | false)[]
  className?: string
}) {
  return (
    <span className={className ? `rows-note item-note ${className}` : 'rows-note item-note'}>
      {rarity && <RarityMark rarity={rarity} sealed={sealed} />}
      {parts.filter(Boolean).map((part) => (
        <span key={part as string} className="item-note-part user-copy">
          {part}
        </span>
      ))}
    </span>
  )
}
