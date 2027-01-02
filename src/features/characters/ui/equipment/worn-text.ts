import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { signed } from '@/shared/lib/signed'
import { localizedName } from '@/shared/lib/translations'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import { useEffectText, type Equipped, type ItemDefinition } from '@/features/inventory'
import type { NumberChange } from '../../domain/equipment-numbers'
import type { Active, Penalty } from '../../domain/worn'

/** RYT-291: what is worn, in the reader's words: penalties, effects at work and numbers that change. */
export function useWornText() {
  const { t, i18n } = useTranslation()
  const distance = useDistanceFormat()
  const { lines, damage, on } = useEffectText()
  const names = useCallback(
    (items: Pick<ItemDefinition, 'name' | 'translations'>[]) =>
      new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
        items.map((item) => localizedName(item, i18n.language)),
      ),
    [i18n.language],
  )
  const penalty = (one: Penalty): { what: string; how?: string } => {
    switch (one.kind) {
      case 'strength':
        return {
          what: t('worn.bad.strength', { needs: one.needs }),
          how: t('worn.bad.strengthWhat', { distance: distance.format(10) }),
        }
      case 'stealth':
        return { what: t('worn.bad.stealth') }
      case 'heavyWeapon':
        return {
          what: t('worn.bad.heavyWeapon', { ability: t(`srd.ability.${one.ability}`) }),
          how: t('worn.bad.heavyWeaponWhat'),
        }
      default:
        return { what: t(`worn.bad.${one.kind}`), how: t(`worn.bad.${one.kind}What`) }
    }
  }
  const active = (one: Active): string => {
    switch (one.kind) {
      case 'save':
      case 'check':
      case 'spellAttack':
      case 'spellDc':
        return t(`worn.fx.${one.kind}`, { value: signed(one.value) })
      case 'skill':
        return t('worn.fx.skill', { skill: t(`srd.skill.${one.skill}`), value: signed(one.value) })
      case 'advantage':
        return t(one.evens ? 'worn.fx.evens' : 'worn.fx.advantage', { what: on(one.key) })
      case 'resistance':
      case 'immunity':
        return t(`worn.fx.${one.kind}`, { damage: damage(one.damage) })
      case 'conditionImmunity':
        return t('worn.fx.condition', {
          condition: t(`srd.condition.${one.condition as 'poisoned'}`),
        })
      case 'sense':
        return t('worn.fx.sense', {
          sense: t(`worn.sense.${one.sense}`),
          distance: distance.format(one.feet),
        })
      case 'speed':
        return one.feet === 0
          ? t(`worn.fx.same.${one.way}`)
          : t(`worn.fx.speed.${one.way}`, { distance: distance.format(one.feet) })
      case 'trait':
        return t(`worn.trait.${one.trait}`)
      case 'charges':
        return t('worn.fx.charges', { count: one.value })
    }
  }
  const number = (change: NumberChange) => {
    const write = (value: number) =>
      change.key === 'attack'
        ? signed(value)
        : change.key === 'speed'
          ? distance.format(value)
          : String(value)
    return {
      name:
        change.key === 'ac' ||
        change.key === 'attack' ||
        change.key === 'speed' ||
        change.key === 'hp'
          ? t(`worn.number.${change.key}`)
          : t(`srd.abilityShort.${change.key}`),
      from: write(change.from),
      to: write(change.to),
    }
  }
  /** What the weight carried does to the speed. */
  const load = (feet: number) =>
    `${t('worn.bad.load')}. ${t('worn.bad.strengthWhat', { distance: distance.format(feet) })}`
  /** What a piece gives by itself, its armour first: "CA 16", "1d8 cortante", its magic. */
  const gives = ({ definition }: Pick<Equipped, 'definition'>): string[] => {
    const { properties, category } = definition
    const own: string[] = []
    if (category === 'armor' && properties.base !== undefined)
      own.push(t('worn.fx.ac', { value: properties.base + (properties.acBonus ?? 0) }))
    if (category === 'shield') own.push(t('worn.fx.ac', { value: signed(properties.acBonus ?? 2) }))
    const dice = properties.dice ?? (properties.flatDamage && String(properties.flatDamage))
    if (category === 'weapon' && dice)
      own.push(
        [dice, properties.damageType && t(`inventory.damage.${properties.damageType}`)]
          .filter(Boolean)
          .join(' '),
      )
    return [...own, ...lines(definition)]
  }
  /** The most of a piece in a word or two, for the place it is in; nothing when it does nothing by itself. */
  const brief = ({ properties, category }: ItemDefinition): string | null => {
    const fx = properties.effects ?? {}
    const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)
    if (category === 'armor' && properties.base !== undefined)
      return t('worn.fx.ac', { value: properties.base + (properties.acBonus ?? 0) })
    if (category === 'shield')
      return t('worn.fx.ac', { value: signed((properties.acBonus ?? 2) + (fx.acBonus ?? 0)) })
    const ac = (properties.acBonus ?? 0) + (fx.acBonus ?? 0)
    if (ac) return t('worn.fx.ac', { value: signed(ac) })
    if (fx.unarmoredBase) return t('worn.fx.ac', { value: fx.unarmoredBase })
    const [fixed] = Object.entries(fx.abilitySet ?? {})
    const [added] = Object.entries(fx.abilityBonus ?? {})
    const scored = fixed ?? added
    if (scored)
      return t('worn.fx.score', {
        ability: t(`srd.abilityShort.${scored[0] as 'str'}`),
        value: fixed ? scored[1] : signed(scored[1]),
      })
    if (fx.saveBonus) return t('worn.brief.save', { value: signed(fx.saveBonus) })
    if (fx.spellAttackBonus) return t('worn.brief.spell', { value: signed(fx.spellAttackBonus) })
    if (fx.advantage?.[0]) return cap(t(`worn.brief.${fx.advantage[0]}`))
    const hurt = fx.immunities?.[0] ?? fx.resistances?.[0]
    if (hurt) return cap(t(`worn.element.${hurt}`))
    const [way] = Object.keys(fx.speeds ?? {})
    if (way) return t(`worn.brief.${way as 'fly'}`)
    if (fx.senses) return t('worn.brief.senses')
    if (fx.charges) return t('worn.fx.charges', { count: fx.charges })
    return null
  }
  return { names, penalty, active, number, gives, brief, load }
}
