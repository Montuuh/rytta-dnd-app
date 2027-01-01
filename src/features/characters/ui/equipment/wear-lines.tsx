import { useTranslation } from 'react-i18next'
import type { ItemDefinition } from '@/features/inventory'
import { numberChanges, type WornNumbers } from '../../domain/equipment-numbers'
import { burden, penalties } from '../../domain/worn'
import { Changes } from './changes'
import { useWornText } from './worn-text'

/** What of an item the change of the armour class has already said, or cannot be true: it is left out. */
const withoutArmorClass = ({ properties, ...item }: ItemDefinition): ItemDefinition => {
  const { base: _base, acBonus: _acBonus, effects, ...rest } = properties
  const { acBonus: _worn, unarmoredBase: _bare, unarmored: _un, ...others } = effects ?? {}
  return {
    ...item,
    category: item.category === 'shield' || item.category === 'armor' ? 'gear' : item.category,
    properties: { ...rest, ...(Object.keys(others).length > 0 && { effects: others }) },
  } as ItemDefinition
}

/**
 * RYT-291 (E2): what would happen with something on, said before it is: the numbers that change, what goes
 * against the character, what else it gives, and what is put away.
 */
export function WearLines({
  definition,
  before,
  after,
  away,
  manualAc,
  attunement,
  described = false,
}: {
  definition: ItemDefinition
  before: WornNumbers
  after: WornNumbers
  away: ItemDefinition[]
  /** The armour class is set by hand: nothing worn moves it. */
  manualAc: boolean
  /** Its magic works, waits to be attuned, or works in another copy. */
  attunement: 'works' | 'waits' | 'twin'
  /** What the item gives is already read beside this. */
  described?: boolean
}) {
  const { t } = useTranslation()
  const { gives, penalty, names, load } = useWornText()
  const changes = numberChanges(before, after).filter(
    (change) => !(manualAc && change.key === 'ac'),
  )
  const told = manualAc || changes.some((change) => change.key === 'ac')
  const against = penalties(after.build, after.worn).filter((one) => one.item.id === definition.id)
  const silent = against.some((one) => one.kind === 'noDamage' || one.kind === 'untrainedShield')
  // What it adds to the load, as the change of speed beside it says it.
  const heavier = Math.max(0, burden(after.speed) - burden(before.speed))
  const gifts = silent
    ? []
    : gives({ definition: told ? withoutArmorClass(definition) : definition })
  const magic = gives({ definition: manualAc ? withoutArmorClass(definition) : definition })
  const notes = [
    attunement === 'works' && !described && gifts.join(' · '),
    attunement === 'twin' && t('worn.attune.twin'),
    attunement === 'waits' &&
      (magic.length > 0 && !described
        ? t('worn.withAttunement', { effects: magic.join(' · ') })
        : t('worn.attune.needs')),
    away.length > 0 && t('worn.putsAway', { names: names(away) }),
  ].filter(Boolean)
  return (
    <>
      <Changes changes={changes} />
      {against.map((one) => {
        const { what, how } = penalty(one)
        return (
          <span key={one.kind} className="worn-warns">
            {[what, how].filter(Boolean).join('. ')}
          </span>
        )
      })}
      {heavier > 0 && <span className="worn-warns">{load(heavier)}</span>}
      {notes.map((note) => (
        <span key={String(note)} className="rows-note">
          {note}
        </span>
      ))}
      {!described && changes.length + against.length + notes.length === 0 && (
        <span className="rows-note">{t('worn.sameNumbers')}</span>
      )}
    </>
  )
}
