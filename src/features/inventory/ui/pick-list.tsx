import { UnstyledButton } from '@mantine/core'
import { Check } from 'lucide-react'
import '@/shared/ui/rows.css'
import type { ItemDefinition, Rarity } from '../domain/item'
import { ItemNote } from './item-note'
import { ItemThing } from './item-thing'
import './pick-list.css'

export type PickEntry = {
  id: string
  name: string
  /** What the quiet line says after the rarity. */
  meta: readonly (string | null | undefined)[]
  item: Pick<ItemDefinition, 'icon' | 'category' | 'basic_key' | 'image_path'> & { rarity: Rarity }
}

/** One-choice list of items: ruled rows with the painting, the name and one quiet line; the pick is pressed. */
export function PickList({
  entries,
  selected,
  label,
  disabled,
  onPick,
}: {
  entries: PickEntry[]
  selected: string | null
  label: string
  disabled?: boolean
  onPick: (id: string) => void
}) {
  return (
    <div className="rows pick-one" role="group" aria-label={label}>
      {entries.map((entry) => {
        const on = entry.id === selected
        return (
          <div key={entry.id} className="rows-line" data-current={on || undefined}>
            <UnstyledButton
              aria-pressed={on}
              className="rows-press"
              disabled={disabled}
              onClick={() => onPick(entry.id)}
            >
              <span className="rows-face" aria-hidden="true">
                <ItemThing item={entry.item} size={44} />
              </span>
              <span className="rows-words">
                <span className="rows-name user-copy">{entry.name}</span>
                <ItemNote rarity={entry.item.rarity} parts={entry.meta} />
              </span>
              <span className="pick-one-check" aria-hidden="true">
                {on && <Check size={20} />}
              </span>
            </UnstyledButton>
          </div>
        )
      })}
    </div>
  )
}
