import { stackImage, stackName } from '../domain/copy'
import { GlossaryTerm, glossaryIds } from '@/features/glossary'
import { useRef, useState, type ReactNode } from 'react'
import { Text, UnstyledButton, useComputedColorScheme } from '@mantine/core'
import { signed, signedTerm } from '@/shared/lib/signed'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { Shield } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  armorClass,
  attacks,
  canEquip,
  equippedBySlot,
  proficiencyBonus,
  slotsFor,
  type Attack,
} from '../domain/equipment'
import {
  equipmentSlots,
  type EquipmentSlot,
  type ItemDefinition,
  type ItemStack,
} from '../domain/item'
import { ItemIcon } from './item-icon'
import { ItemThing } from './item-thing'
import { slotGlyphs } from './item-visuals'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { damageGlyphs } from '@/shared/ui/glyphs/damage-types'
import { WordGlyph } from '@/shared/ui/glyphs/word-glyph'
import { QuantityTag } from '@/shared/ui/quantity-tag'
import '@/shared/ui/rows.css'
import './paper-doll.css'

/** The bonus of a damage line as it is read aloud: ` + 3`, ` − 1`, nothing for 0. */
const damageBonus = (value: number) => (value === 0 ? '' : ` ${signedTerm(value)}`)

/** One attack list for the sheet tile, the sheet block and the equipment view: callers compute
 * `lines` once with `attacks(...)` so every place shows the same numbers. */
export function AttackLines({
  lines,
  renderRoll,
}: {
  lines: Attack[]
  /** Wraps the to-hit number and the damage dice of a line, so a sheet can make them rollable;
   * the equipment view leaves them as text. */
  renderRoll?: (line: Attack, part: 'hit' | 'damage' | 'versatile', content: ReactNode) => ReactNode
}) {
  const { t } = useTranslation()
  const { range } = useDistanceFormat()
  if (lines.length === 0)
    return (
      <Text size="sm" c="dimmed">
        {t('inventory.attacks.none')}
      </Text>
    )
  const wrap = (line: Attack, part: 'hit' | 'damage' | 'versatile', content: ReactNode) =>
    renderRoll ? renderRoll(line, part, content) : content
  return (
    <ul className="attack-lines">
      {lines.map((line) => {
        const hitParts = [
          `${signed(line.abilityMod)} ${t(`srd.abilityShort.${line.ability}`)}`,
          t('inventory.attacks.partProf', { value: signed(line.proficiency) }),
          ...(line.itemAttackBonus
            ? [t('inventory.attacks.partItem', { value: signed(line.itemAttackBonus) })]
            : []),
        ].join(' ')
        return (
          <li key={line.stackId}>
            <span className="attack-name user-copy">{line.name}</span>
            <span className="attack-bonus">
              <span className="attack-label">{t('inventory.attacks.hitLabel')}</span>{' '}
              {wrap(
                line,
                'hit',
                <span
                  className="attack-value"
                  aria-label={t('inventory.attacks.toHit', { value: signed(line.attack) })}
                >
                  {signed(line.attack)}
                </span>,
              )}
            </span>
            <span className="attack-damage">
              <span className="attack-label">{t('inventory.attacks.damageLabel')}</span>{' '}
              {wrap(
                line,
                'damage',
                <>
                  {line.dice}
                  {damageBonus(line.damageBonus)}
                </>,
              )}
              {line.damageType && (
                <>
                  {' '}
                  <WordGlyph icon={damageGlyphs[line.damageType]} />
                  <GlossaryTerm id={glossaryIds.damage(line.damageType)}>
                    {t(`inventory.damage.${line.damageType}`)}
                  </GlossaryTerm>
                </>
              )}
              {line.itemDamageBonus
                ? ` · ${t('inventory.attacks.partDamage', { value: signed(line.itemDamageBonus) })}`
                : ''}
              {line.versatileDice && (
                <>
                  {' · '}
                  {wrap(
                    line,
                    'versatile',
                    t('inventory.attacks.twoHands', {
                      dice: `${line.versatileDice}${damageBonus(line.damageBonus)}`,
                    }),
                  )}
                </>
              )}
              {line.range ? ` · ${range(line.range)}` : ''}
            </span>
            <span className="attack-breakdown">{hitParts}</span>
          </li>
        )
      })}
    </ul>
  )
}

/** Equipment sockets around the portrait medallion; tapping a socket opens its picker. */
export function PaperDoll({
  stacks,
  definitions,
  dexterity,
  effectiveAc,
  strength,
  level,
  monkLevel,
  canEdit,
  pending,
  portrait,
  onEquip,
  onUnequip,
}: {
  stacks: ItemStack[]
  definitions: Map<string, ItemDefinition>
  dexterity: number
  effectiveAc?: number
  strength: number
  level: number
  monkLevel?: number
  canEdit: boolean
  pending: boolean
  portrait: React.ReactNode
  onEquip: (stack: ItemStack, slot: EquipmentSlot) => void
  onUnequip: (stack: ItemStack, done?: () => void) => void
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const scheme = useComputedColorScheme('dark')
  const [picking, setPicking] = useState<EquipmentSlot | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  // The picker unmounts on close, so return focus to the socket explicitly.
  const closePicker = () => {
    setPicking(null)
    requestAnimationFrame(() => opener.current?.isConnected && opener.current.focus())
  }
  const equipped = equippedBySlot(stacks, definitions)
  const twoHanded = equipped.get('main_hand')?.definition.slot_kind === 'two_hands'
  const candidates = picking
    ? stacks.filter((stack) => {
        const definition = definitions.get(stack.definition_id)
        return (
          !stack.equipped_slot &&
          stack.quantity > 0 &&
          definition &&
          slotsFor(definition.slot_kind).includes(picking) &&
          canEquip(definition.slot_kind, picking, equipped)
        )
      })
    : []
  const current = picking ? equipped.get(picking) : undefined
  const currentName = current ? stackName(current.stack, current.definition, i18n.language) : ''
  return (
    <div className="paper-doll-view">
      <div
        className={scheme === 'light' ? 'paper-doll dark-ground' : 'paper-doll'}
        role="list"
        aria-label={t('inventory.view.equipment')}
      >
        <div className="doll-portrait">{portrait}</div>
        {equipmentSlots.map((slot) => {
          const entry = equipped.get(slot)
          const blocked = slot === 'off_hand' && twoHanded
          const label = t(`inventory.slot.${slot}`)
          const SlotGlyph = blocked ? CrossedSwordsGlyph : slotGlyphs[slot]
          return (
            <div role="listitem" key={slot} className={`doll-socket socket-${slot}`}>
              <UnstyledButton
                className="socket"
                data-filled={entry ? true : undefined}
                data-blocked={blocked || undefined}
                disabled={!canEdit || blocked}
                aria-disabled={pending || undefined}
                aria-label={
                  entry
                    ? t('inventory.socket.filled', {
                        slot: label,
                        name: stackName(entry.stack, entry.definition, i18n.language),
                      })
                    : blocked
                      ? t('inventory.socket.blocked', { slot: label })
                      : t('inventory.socket.empty', { slot: label })
                }
                onClick={(event) => {
                  if (pending) return
                  opener.current = event.currentTarget
                  setPicking(slot)
                }}
              >
                {entry ? (
                  <ItemIcon
                    icon={entry.definition.icon}
                    imagePath={stackImage(entry.stack, entry.definition)}
                    category={entry.definition.category}
                    basicKey={entry.definition.basic_key}
                    size={64}
                    frame="socket-worn"
                  />
                ) : (
                  <SlotGlyph size={34} aria-hidden="true" />
                )}
              </UnstyledButton>
              <span className="socket-label" aria-hidden="true">
                {entry ? stackName(entry.stack, entry.definition, i18n.language) : label}
              </span>
            </div>
          )
        })}
      </div>
      <div className="doll-stats">
        <div
          className="ac-medallion"
          role="img"
          aria-label={t('inventory.ac', { value: effectiveAc ?? armorClass(dexterity, equipped) })}
        >
          <Shield size={56} aria-hidden="true" strokeWidth={1.2} />
          <span aria-hidden="true">{effectiveAc ?? armorClass(dexterity, equipped)}</span>
        </div>
        <div className="doll-attacks">
          <h2 className="doll-attacks-title">{t('inventory.attacks.title')}</h2>
          <AttackLines
            lines={attacks(
              { str: strength, dex: dexterity },
              proficiencyBonus(level),
              equippedBySlot(stacks, definitions),
              { monkLevel, includeUnarmed: true, unarmedName: t('inventory.attacks.unarmed') },
            )}
          />
        </div>
      </div>
      {picking && (
        <Drawer
          opened
          onClose={closePicker}
          position={phone ? 'bottom' : 'right'}
          size={phone ? 'auto' : 380}
          title={t(`inventory.slot.${picking}`)}
          closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
        >
          {current ? (
            <div className="rows">
              <div className="rows-line doll-worn">
                <span className="rows-face">
                  <ItemThing
                    item={current.definition}
                    image={stackImage(current.stack, current.definition)}
                    size={52}
                    viewable={currentName}
                  />
                </span>
                <UnstyledButton
                  className="rows-press"
                  disabled={pending}
                  onClick={() => {
                    onUnequip(current.stack)
                    closePicker()
                  }}
                >
                  <span className="rows-name user-copy">
                    {t('inventory.socket.unequip', { name: currentName })}
                  </span>
                </UnstyledButton>
              </div>
            </div>
          ) : candidates.length > 0 ? (
            <div className="rows">
              {candidates.map((stack) => {
                const definition = definitions.get(stack.definition_id)!
                return (
                  <div className="rows-line" key={stack.id}>
                    <UnstyledButton
                      className="rows-press"
                      disabled={pending}
                      onClick={() => {
                        onEquip(stack, picking)
                        closePicker()
                      }}
                    >
                      <span className="rows-face">
                        <ItemThing
                          item={definition}
                          image={stackImage(stack, definition)}
                          size={48}
                        />
                      </span>
                      <span className="rows-name user-copy">
                        {stackName(stack, definition, i18n.language)}
                      </span>
                      <QuantityTag value={stack.quantity} className="picker-quantity" />
                    </UnstyledButton>
                  </div>
                )
              })}
            </div>
          ) : (
            <Text size="sm" c="dimmed">
              {t('inventory.socket.nothing')}
            </Text>
          )}
        </Drawer>
      )}
    </div>
  )
}
