import { Checkbox } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { RollHint, RollPoint, checkSpec } from '@/features/dice'
import { GlossaryTerm, glossaryIds } from '@/features/glossary'
import { checkBonus, finalAbilities, saveBonus, signed } from '../../domain/rules'
import { abilityKeys, type Ability } from '../../domain/srd'
import type { PanelProps } from './panel-types'
import { useWornText } from '../equipment/worn-text'
import { Stepper } from './widgets'
import './abilities.css'

/** RYT-073 abilities with their saving throws, always visible (never behind a tile). Edit mode
 * changes the final score in place (the background bonus stays) and the save proficiency. */
export function AbilityStrip({ build, changes, level, editing, change }: PanelProps) {
  const { t } = useTranslation()
  const { names } = useWornText()
  const scores = finalAbilities(build)
  const setScore = (key: Ability, score: number) =>
    change((draft) => ({
      ...draft,
      build: {
        ...draft.build,
        abilityMethod: 'manual',
        baseAbilities: {
          ...draft.build.baseAbilities,
          [key]: Math.min(30, Math.max(1, score - draft.build.bonuses[key])),
        },
      },
    }))
  const toggleSave = (key: Ability, on: boolean) =>
    change((draft) => ({
      ...draft,
      build: {
        ...draft.build,
        saves: abilityKeys.filter((item) => (item === key ? on : draft.build.saves.includes(item))),
      },
    }))
  return (
    <section className="panel-abilities" aria-labelledby="panel-abilities-title">
      <h2 id="panel-abilities-title" className="panel-section-title">
        {t('panel.abilitiesAndSaves')}
      </h2>
      {!editing && <RollHint />}
      <ul className="ability-strip" data-editing={editing || undefined}>
        {abilityKeys.map((key) => {
          const proficient = build.saves.includes(key)
          const saveValue = saveBonus(build, level, key)
          const save = signed(saveValue)
          const check = checkBonus(build, key)
          const name = t(`srd.ability.${key}`)
          return (
            <li
              key={key}
              className="ability-medal"
              data-proficient={proficient || undefined}
              data-worn={changes.some((one) => one.ability === key) || undefined}
            >
              <span className="ability-name">
                <GlossaryTerm id={glossaryIds.ability(key)}>
                  <abbr title={name} aria-hidden="true">
                    {t(`srd.abilityShort.${key}`)}
                  </abbr>
                  <span className="visually-hidden">{name}</span>
                </GlossaryTerm>
                {!editing && <span className="ability-score">{scores[key]}</span>}
              </span>
              <span className="ability-mod">
                <RollPoint
                  spec={editing ? null : checkSpec('ability', key, check)}
                  formula="append"
                  dense
                  className="ability-roll"
                  describe={t('panel.modifier', { value: signed(check) })}
                >
                  <span aria-hidden="true">{signed(check)}</span>
                  <span className="visually-hidden">
                    {t('panel.modifier', { value: signed(check) })}
                  </span>
                </RollPoint>
              </span>
              {editing ? (
                <>
                  <Stepper
                    label={t('panel.score', { ability: name })}
                    name={t('panel.scoreName', { ability: name })}
                    value={scores[key]}
                    min={1}
                    max={30}
                    onChange={(value) => setScore(key, value)}
                  />
                  <Checkbox
                    size="md"
                    className="ability-save-toggle"
                    label={t('panel.saveProficient', { value: save })}
                    aria-label={t('panel.saveProficientFor', { ability: name })}
                    checked={proficient}
                    onChange={(event) => toggleSave(key, event.currentTarget.checked)}
                  />
                </>
              ) : (
                <>
                  <span className="ability-save">
                    <RollPoint
                      spec={checkSpec('save', key, saveValue)}
                      formula="replace"
                      dense
                      className="ability-roll"
                      describe={`${t('sheet.saveLabel', { ability: name, value: save })}${
                        proficient ? `, ${t('sheet.proficient')}` : ''
                      }`}
                      prefix={
                        <span className="ability-save-word" aria-hidden="true">
                          {proficient && <span className="ability-save-dot" />}
                          {t('sheet.saveShort')}{' '}
                        </span>
                      }
                    >
                      <span className="visually-hidden">
                        {t('sheet.saveLabel', { ability: name, value: save })}
                        {proficient ? `, ${t('sheet.proficient')}` : ''}
                      </span>
                      <span aria-hidden="true">{save}</span>
                    </RollPoint>
                  </span>
                </>
              )}
            </li>
          )
        })}
      </ul>
      {changes.length > 0 && (
        <ul className="ability-worn">
          {changes.map(({ ability, from, to, by }) => (
            <li key={ability}>
              <b>{t('worn.score', { ability: t(`srd.abilityShort.${ability}`), from, to })}</b>{' '}
              {t('worn.by', { names: names(by) })}
            </li>
          ))}
        </ul>
      )}
      {!editing && build.saves.length > 0 && (
        // Each save already says it; this line tells what the mark is to whoever sees it.
        <p className="ability-key" aria-hidden="true">
          <span className="ability-save-dot" />
          {t('sheet.proficient')}
        </p>
      )}
    </section>
  )
}
