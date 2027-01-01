import type { ReactNode } from 'react'
import { Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { GlossaryTerm, glossaryIds } from '@/features/glossary'
import { signed, signedTerm } from '@/shared/lib/signed'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import { damageGlyphs } from '@/shared/ui/glyphs/damage-types'
import { WordGlyph } from '@/shared/ui/glyphs/word-glyph'
import type { Attack } from '../domain/equipment'
import './attack-lines.css'

/** The bonus of a damage line as it is read aloud: ` + 3`, ` − 1`, nothing for 0. */
const damageBonus = (value: number) => (value === 0 ? '' : ` ${signedTerm(value)}`)
const masteries = ['cleave', 'graze', 'nick', 'push', 'sap', 'slow', 'topple', 'vex'] as const
type Mastery = (typeof masteries)[number]
const isMastery = (word: string | undefined): word is Mastery => masteries.includes(word as Mastery)

/** One attack list for the sheet tile, the sheet block and the equipment view: callers compute
 * `lines` once with `attacks(...)` so every place shows the same numbers. */
export function AttackLines({
  lines,
  renderRoll,
  mastery = false,
}: {
  lines: Attack[]
  /** Wraps the to-hit number and the damage dice of a line, so a sheet can make them rollable;
   * the equipment view leaves them as text. */
  renderRoll?: (line: Attack, part: 'hit' | 'damage' | 'versatile', content: ReactNode) => ReactNode
  /** The class uses the mastery of its weapons. */
  mastery?: boolean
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
          ...(line.untrained
            ? []
            : [t('inventory.attacks.partProf', { value: signed(line.proficiency) })]),
          ...(line.itemAttackBonus
            ? [t('inventory.attacks.partItem', { value: signed(line.itemAttackBonus) })]
            : []),
        ].join(' ')
        const words = [
          ...(mastery && isMastery(line.mastery)
            ? [
                <GlossaryTerm key="mastery" id={`mastery.${line.mastery}`}>
                  {t('inventory.attacks.mastery', { name: t(`worn.mastery.${line.mastery}`) })}
                </GlossaryTerm>,
              ]
            : []),
          ...(line.traits ?? []).map((trait) => (
            <GlossaryTerm key={trait} id={glossaryIds.property(trait)}>
              {t(`worn.property.${trait}`)}
            </GlossaryTerm>
          )),
        ]
        return (
          <li key={line.stackId}>
            <span className="attack-name user-copy">
              {line.name}
              {line.second && (
                <small className="attack-second"> {t('inventory.attacks.second')}</small>
              )}
            </span>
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
              {line.extraDamage &&
                ` ${
                  line.extraDamage.type
                    ? t('worn.fx.extraOf', {
                        dice: line.extraDamage.dice,
                        damage: t(`worn.hurt.${line.extraDamage.type}`),
                      })
                    : t('worn.fx.extra', { dice: line.extraDamage.dice })
                }`}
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
            {words.length > 0 && <span className="attack-words">{words}</span>}
            {(line.untrained || line.tooHeavy) && (
              <span className="attack-bad">
                {[
                  line.untrained && t('worn.bad.untrainedWeapon'),
                  line.tooHeavy && t('worn.bad.heavyWeaponWhat'),
                ]
                  .filter(Boolean)
                  .join('. ')}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
