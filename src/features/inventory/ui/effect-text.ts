import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { signed, signedWith } from '@/shared/lib/signed'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import type { AdvantageKey, DamageType } from '../domain/effects'
import type { ItemDefinition } from '../domain/item'

/**
 * RYT-290: what an item does to who wears it, in words, the shortest and most used first. Its dice, its
 * armour class and its weight are not here: the card and the shop already say them.
 */
export function useEffectText() {
  const { t } = useTranslation()
  const { format } = useDistanceFormat()
  const damage = useCallback((type: DamageType) => t(`worn.hurt.${type}`), [t])
  const on = useCallback((key: AdvantageKey) => t(`worn.on.${key}`), [t])
  const lines = useCallback(
    (definition: Pick<ItemDefinition, 'category' | 'properties'>): string[] => {
      const { properties, category } = definition
      const fx = properties.effects ?? {}
      const own = category === 'armor' || category === 'shield' ? 0 : (properties.acBonus ?? 0)
      const ac = own + (fx.acBonus ?? 0)
      const list: (string | false | 0 | undefined)[] = [
        ac !== 0 && t(fx.unarmored ? 'worn.fx.acBare' : 'worn.fx.ac', { value: signed(ac) }),
        fx.unarmoredBase && t('worn.fx.acRobe', { value: fx.unarmoredBase }),
        ...Object.entries(fx.abilitySet ?? {}).map(([ability, value]) =>
          t('worn.fx.score', { ability: t(`srd.abilityShort.${ability as 'str'}`), value }),
        ),
        ...Object.entries(fx.abilityBonus ?? {}).map(([ability, value]) =>
          t('worn.fx.score', {
            ability: t(`srd.abilityShort.${ability as 'str'}`),
            value: signed(value),
          }),
        ),
        properties.attackBonus && t('worn.fx.attack', { value: signed(properties.attackBonus) }),
        properties.damageBonus && t('worn.fx.damage', { value: signed(properties.damageBonus) }),
        fx.extraDamage &&
          (fx.extraDamage.type
            ? t('worn.fx.extraOf', {
                dice: fx.extraDamage.dice,
                damage: damage(fx.extraDamage.type),
              })
            : t('worn.fx.extra', { dice: fx.extraDamage.dice })),
        fx.saveBonus && t('worn.fx.save', { value: signed(fx.saveBonus) }),
        fx.checkBonus && t('worn.fx.check', { value: signed(fx.checkBonus) }),
        ...Object.entries(fx.skillBonus ?? {}).map(([skill, value]) =>
          t('worn.fx.skill', {
            skill: t(`srd.skill.${skill as 'stealth'}`),
            value: signed(value),
          }),
        ),
        fx.spellAttackBonus && t('worn.fx.spellAttack', { value: signed(fx.spellAttackBonus) }),
        fx.spellDcBonus && t('worn.fx.spellDc', { value: signed(fx.spellDcBonus) }),
        fx.hpPerLevel && t('worn.fx.hp', { value: signed(fx.hpPerLevel) }),
        properties.speedBonus &&
          t('worn.fx.pace', { value: signedWith(properties.speedBonus, format) }),
        ...(fx.advantage ?? []).map((key) => t('worn.fx.advantage', { what: on(key) })),
        ...(fx.disadvantage ?? []).map((key) => t('worn.fx.disadvantage', { what: on(key) })),
        ...(fx.immunities ?? []).map((type) => t('worn.fx.immunity', { damage: damage(type) })),
        ...(fx.resistances ?? []).map((type) => t('worn.fx.resistance', { damage: damage(type) })),
        ...(fx.conditionImmunities ?? []).map((condition) =>
          t('worn.fx.condition', { condition: t(`srd.condition.${condition as 'poisoned'}`) }),
        ),
        ...Object.entries(fx.senses ?? {}).map(([sense, feet]) =>
          t('worn.fx.sense', {
            sense: t(`worn.sense.${sense as 'darkvision'}`),
            distance: format(feet),
          }),
        ),
        ...Object.entries(fx.speeds ?? {}).map(([way, feet]) =>
          feet === 0
            ? t(`worn.fx.same.${way as 'fly'}`)
            : t(`worn.fx.speed.${way as 'fly'}`, { distance: format(feet) }),
        ),
        ...(fx.traits ?? []).map((trait) => t(`worn.trait.${trait}`)),
        fx.charges && t('worn.fx.charges', { count: fx.charges }),
      ]
      return list.filter((line): line is string => Boolean(line))
    },
    [t, format, damage, on],
  )
  return { lines, damage, on }
}
