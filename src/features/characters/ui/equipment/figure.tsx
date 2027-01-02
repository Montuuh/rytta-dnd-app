import { UnstyledButton } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import {
  ItemIcon,
  lacksDamage,
  isSealed,
  pictureKey,
  portraitQuery,
  Seal,
  slotGlyphs,
  stackImage,
  stackName,
  type EquipmentSlot,
  type ItemDefinition,
  type ItemStack,
} from '@/features/inventory'
import { signed } from '@/shared/lib/signed'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { SparklesGlyph } from '@/shared/ui/glyphs/drawings/sparkles'
import { artUrl } from '@/shared/ui/art-url'
import { usePicture } from '@/shared/ui/use-picture'
import type { WornNumbers } from '../../domain/equipment-numbers'
import { markOf } from '../../domain/worn'
import { Gem, Gems } from './gems'
import { useWornText } from './worn-text'
import { fitting, type Place } from './places'
import './figure.css'

const sides: readonly Place[][] = [
  ['head', 'neck', 'cloak', 'wrists', 'hands'],
  ['ring_1', 'ring_2', 'belt', 'feet', 'carried'],
]
const foot: readonly EquipmentSlot[] = ['main_hand', 'body', 'off_hand']

const stand = artUrl('equipment/stand')
/**
 * RYT-291 (E1): the character at full height with their places around: small ones at the sides, the hands and
 * the armour larger at the foot. Under each piece, what it gives; on an empty place, how many things of the
 * satchel would go there. The board is dark in every theme, as the paintings are.
 */
export function Figure({
  numbers,
  stacks,
  definitions,
  portrait,
  disabled,
  onOpen,
}: {
  numbers: WornNumbers
  stacks: ItemStack[]
  definitions: Map<string, ItemDefinition>
  portrait: string | null | undefined
  /** Somebody who only looks: the places still open, to read what is there. */
  disabled?: boolean
  onOpen: (place: Place, opener: HTMLElement) => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const { brief } = useWornText()
  const signedUrl = useQuery(portraitQuery(state.user!.id, portrait ?? null))
  // Nobody has painted them, or their picture does not come: a stand with nothing of anybody's on it.
  const face = usePicture(signedUrl.data, portrait && signedUrl.isPending ? null : stand)
  const { slots, carried } = numbers.worn
  const waiting = stacks.some((stack) => stack.attunement === 'pending' && stack.quantity > 0)
  const attuned = new Set(
    stacks
      .filter(
        (s) =>
          s.attunement === 'attuned' &&
          s.quantity > 0 &&
          definitions.get(s.definition_id)?.properties.attunement,
      )
      .map((s) => s.definition_id),
  ).size

  const place = (slot: Place, large = false) => {
    const entry = slot === 'carried' ? undefined : slots.get(slot)
    const main = slots.get('main_hand')
    const both =
      slot === 'off_hand' && !entry && main?.definition.slot_kind === 'two_hands' ? main : undefined
    const label = slot === 'carried' ? t('worn.slot.carried') : t(`inventory.slot.${slot}`)
    const short = t(`worn.slot.${slot}`)
    const name = entry ? stackName(entry.stack, entry.definition, i18n.language) : ''
    const mark = entry ? markOf(stacks, entry) : null
    const asleep = entry?.works === false
    const line = numbers.attacks.find((attack) => attack.stackId === entry?.stack.id)
    const have = disabled ? 0 : fitting(slot, stacks, definitions).length
    const word = entry
      ? asleep && entry.definition.category === 'gear'
        ? t(mark === 'pending' ? 'worn.word.waiting' : 'worn.word.asleep')
        : line
          ? signed(line.attack)
          : lacksDamage(entry.definition)
            ? t('worn.word.noDamage')
            : (brief(entry.definition) ?? short)
      : both
        ? t('worn.word.bothHands')
        : short
    const Glyph = slot === 'carried' ? SparklesGlyph : both ? CrossedSwordsGlyph : slotGlyphs[slot]
    const first = slot === 'carried' ? carried[0] : undefined
    return (
      <li key={slot} className="figure-place" data-slot={slot}>
        <UnstyledButton
          className="figure-socket"
          data-filled={entry || first ? true : undefined}
          data-large={large || undefined}
          data-asleep={(asleep && entry?.definition.category === 'gear') || undefined}
          aria-haspopup="dialog"
          aria-label={
            slot === 'carried'
              ? t('worn.socket.carried', { count: carried.length })
              : entry
                ? t(
                    !asleep
                      ? 'inventory.socket.filled'
                      : mark === 'pending'
                        ? 'worn.socket.waiting'
                        : mark === 'twin'
                          ? 'worn.socket.twin'
                          : 'worn.socket.asleep',
                    {
                      slot: label,
                      name: isSealed(entry.definition)
                        ? `${name}, ${t('secret.unidentified').toLowerCase()}`
                        : name,
                    },
                  )
                : both
                  ? t('worn.socket.bothHands', {
                      slot: label,
                      name: stackName(both.stack, both.definition, i18n.language),
                    })
                  : have > 0
                    ? t('worn.socket.have', { slot: label, count: have })
                    : t('inventory.socket.empty', { slot: label })
          }
          onClick={(event) => onOpen(slot, event.currentTarget)}
        >
          <span className="figure-ring">
            {entry || first ? (
              <ItemIcon
                icon={(entry ?? first)!.definition.icon}
                imagePath={stackImage((entry ?? first)!.stack, (entry ?? first)!.definition)}
                category={(entry ?? first)!.definition.category}
                basicKey={pictureKey((entry ?? first)!.definition)}
                size={large ? 60 : 44}
                frame="figure-worn"
              />
            ) : (
              <Glyph size={large ? 32 : 24} aria-hidden="true" />
            )}
            {entry && isSealed(entry.definition) && <Seal />}
            {mark && (
              <span className="figure-gem">
                <Gem state={mark} />
              </span>
            )}
            {!entry && !both && have > 0 && (
              <span className="figure-have" aria-hidden="true">
                {have}
              </span>
            )}
          </span>
          <span className="figure-word" aria-hidden="true">
            {word}
          </span>
        </UnstyledButton>
      </li>
    )
  }
  return (
    <div className="figure dark-ground">
      {face.src && (
        <img
          className="figure-art"
          data-stand={face.src === stand || undefined}
          src={face.src}
          alt=""
          draggable={false}
          onError={face.onError}
        />
      )}
      {sides.map((side, at) => (
        <ul key={side[0]} className="figure-side" data-side={at === 0 ? 'start' : 'end'}>
          {side.map((slot) => place(slot))}
        </ul>
      ))}
      <div className="figure-gems">
        <Gems attuned={attuned} pending={waiting} named />
      </div>
      <ul className="figure-foot">{foot.map((slot) => place(slot, true))}</ul>
    </div>
  )
}
