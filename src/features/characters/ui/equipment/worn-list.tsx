import { UnstyledButton } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import {
  isSealed,
  ItemThing,
  equipmentSlots,
  stackImage,
  stackName,
  type Equipped,
  type EquipmentSlot,
  type ItemStack,
} from '@/features/inventory'
import type { WornNumbers } from '../../domain/equipment-numbers'
import { markOf, penalties } from '../../domain/worn'
import type { Place } from './places'
import { Gem } from './gems'
import { useWornText } from './worn-text'
import '@/shared/ui/rows.css'
import './worn-list.css'

/** What is in hand and the armour first, as at the foot of the figure. */
const order: readonly EquipmentSlot[] = [
  'main_hand',
  'off_hand',
  'body',
  ...equipmentSlots.filter((slot) => !['main_hand', 'off_hand', 'body'].includes(slot)),
]

/** RYT-291: what each thing gives, in words; first, what goes against its wearer. A line opens its place. */
export function WornList({
  numbers,
  stacks,
  onOpen,
}: {
  numbers: WornNumbers
  stacks: ItemStack[]
  onOpen: (place: Place, opener: HTMLElement) => void
}) {
  const { t, i18n } = useTranslation()
  const { gives, penalty, names } = useWornText()
  const { slots, carried } = numbers.worn
  const entries: [Place, Equipped][] = [
    ...order.flatMap((slot): [Place, Equipped][] =>
      slots.has(slot) ? [[slot, slots.get(slot)!]] : [],
    ),
    ...carried.map((entry): [Place, Equipped] => ['carried', entry]),
  ]
  const against = penalties(numbers.build, numbers.worn)
  if (entries.length === 0) return <p className="worn-none">{t('worn.nothing')}</p>
  return (
    <ul className="rows worn-list">
      {against.map((one) => {
        const { what, how } = penalty(one)
        return (
          <li key={`${one.kind}-${one.item.id}`} className="rows-line worn-against">
            <span className="rows-words">
              <span className="rows-name">{what}</span>
              <span className="rows-note">
                {[how, names([one.item])].filter(Boolean).join(' · ')}
              </span>
            </span>
          </li>
        )
      })}
      {entries.map(([place, entry]) => {
        const mark = markOf(stacks, entry)
        return (
          <li key={entry.stack.id} className="rows-line">
            <UnstyledButton
              className="rows-press"
              aria-haspopup="dialog"
              onClick={(event) => onOpen(place, event.currentTarget)}
            >
              <span className="rows-face">
                <ItemThing
                  item={entry.definition}
                  image={stackImage(entry.stack, entry.definition)}
                  size={48}
                />
              </span>
              <span className="rows-words">
                <span className="rows-name user-copy">
                  {stackName(entry.stack, entry.definition, i18n.language)}
                </span>
                <span className="rows-note">
                  {isSealed(entry.definition) && `${t('secret.unidentified')} · `}
                  {entry.works === false
                    ? t(
                        mark === 'pending'
                          ? 'worn.attune.waits'
                          : mark === 'twin'
                            ? 'worn.attune.twin'
                            : 'worn.attune.needs',
                      )
                    : gives(entry).join(' · ') ||
                      t(`inventory.slotKind.${entry.definition.slot_kind}`)}
                </span>
              </span>
              {mark && <Gem state={mark} />}
            </UnstyledButton>
          </li>
        )
      })}
    </ul>
  )
}
