import { useEffect, useId, useRef, useState } from 'react'
import { ActionIcon, Button, TextInput } from '@mantine/core'
import { Minus, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  DiceModeChoice,
  attemptFor,
  failureReason,
  hitDiceExpression,
  useAppRoll,
  useDiceMode,
  type Attempt,
} from '@/features/dice'
import type { CampaignRoll } from '@/features/campaigns'
import { newRequestId } from '@/shared/lib/request-id'
import { rollValid, shortRestHeal, type DiceChoice } from '../domain/rest'
import { signed } from '@/shared/lib/signed'
import { DiceGlyph } from '@/shared/ui/glyphs/drawings/dice'

/**
 * RYT-080/082: how many hit dice a character spends on a short rest and what they rolled. The
 * Player types the physical dice total or lets Rytta roll 3D dice; CON is added per die.
 */
export function DiceChooser({
  campaignId,
  characterId,
  rolled,
  spentHidden = false,
  onRolled,
  onRefused,
  rollsStatus,
  onRetryRolls,
  die,
  left,
  conMod,
  value,
  room,
  showError = false,
  onChange,
}: {
  campaignId: string
  /** The character that rests; its hit dice rolls are recorded with dice in the app. */
  characterId: string
  /** The roll Rytta already made of these hit dice for this rest, read from the roll log. */
  rolled?: CampaignRoll
  /** The server holds this character's roll but it cannot be read here (the DM rolled it). */
  spentHidden?: boolean
  /** The server made a roll on this screen: the panel keeps it for when the log cannot be read. */
  onRolled: (roll: CampaignRoll) => void
  /** The server refused a roll because one is already held: read its state again. */
  onRefused?: () => void
  /** The roll log has loaded: until then nothing is said about an earlier roll. */
  rollsStatus: 'loading' | 'ready' | 'failed'
  onRetryRolls: () => void
  die: number
  left: number
  conMod: number
  value: DiceChoice
  /** Hit points the character can still get back (max minus current): more is lost. */
  room?: number
  /** A vote was refused for this roll: show the error on the field and move focus to it. */
  showError?: boolean
  onChange: (next: DiceChoice) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [rolling, setRolling] = useState(false)
  const rollInput = useRef<HTMLInputElement>(null)
  // RYT-133: the table's dice mode decides. Physical dice are typed in; dice in the app are rolled
  // here and the total is not typed, so the short rest behaves like initiative and the sheet.
  const { behaviour } = useDiceMode(campaignId)
  const appDice = behaviour === 'app'
  const appRoll = useAppRoll(campaignId)
  const attempt = useRef<Attempt | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const valid = rollValid(value, die)
  useEffect(() => {
    if (showError) rollInput.current?.focus()
  }, [showError])
  const roll = Number(value.roll)
  const heal = valid && value.spent > 0 ? shortRestHeal(value.spent, roll, conMod) : 0
  const con = signed(conMod)
  // One roll per rest: once Rytta has rolled the hit dice the count and the roll are final.
  // The roll log is the source; the panel also keeps the roll made on this screen, so a log that
  // could not load does not make a reopened rest forget it.
  const rolledAlready = appDice && rolled !== undefined
  const lockedHidden = appDice && !rolledAlready && spentHidden
  const dice = rolled ? { values: rolled.dice } : null
  const step = (delta: number) => {
    if (rolledAlready || lockedHidden) return
    const spent = Math.min(left, Math.max(0, value.spent + delta))
    if (spent !== value.spent) onChange({ spent, roll: spent === 0 ? '' : value.roll })
  }
  const autoRoll = async () => {
    if (rolling || value.spent === 0 || die === 0) return
    const expression = hitDiceExpression(value.spent, die, conMod)
    if (!expression) return
    setRolling(true)
    setFailure(null)
    // The server rolls and its dice are the only ones: a failure stops here, and the retry repeats
    // the same request so a roll that was made is returned, not made again.
    attempt.current = attemptFor(attempt.current, expression, newRequestId)
    try {
      const stored = await appRoll(
        { kind: 'hit_die', label: 'hit_die', expression },
        characterId,
        attempt.current.id,
      )
      attempt.current = null
      onRolled(stored)
      const total = String(stored.dice.reduce((sum, item) => sum + item, 0))
      onChange({ spent: value.spent, roll: total })
    } catch (error) {
      const reason = failureReason(error)
      setFailure(reason)
      if (reason === 'already-rolled') onRefused?.()
    } finally {
      setRolling(false)
    }
  }
  return (
    <fieldset className="rest-dice">
      <legend className="rest-dice-title">{t('rest.diceTitle', { die, left })}</legend>
      <DiceModeChoice campaignId={campaignId} />
      <div className="rest-dice-row">
        <div className="rest-stepper" role="group" aria-label={t('rest.diceCount')}>
          <ActionIcon
            variant="default"
            size={44}
            aria-label={t('rest.diceFewer')}
            aria-disabled={value.spent <= 0 || rolledAlready || lockedHidden || undefined}
            onClick={() => step(-1)}
          >
            <Minus size={18} aria-hidden="true" />
          </ActionIcon>
          <span className="rest-stepper-value" aria-live="polite" aria-atomic="true">
            {value.spent}
          </span>
          <ActionIcon
            variant="default"
            size={44}
            aria-label={t('rest.diceMore')}
            aria-disabled={value.spent >= left || rolledAlready || lockedHidden || undefined}
            onClick={() => step(1)}
          >
            <Plus size={18} aria-hidden="true" />
          </ActionIcon>
        </div>
        {value.spent > 0 && appDice && (
          <div className="rest-roll-result">
            <span className="rest-roll-result-label">{t('rest.rollResult')}</span>
            <output className="rest-roll-result-value" data-rolled={rolledAlready || undefined}>
              {rolledAlready ? value.roll : t('rest.notRolled')}
            </output>
          </div>
        )}
        {value.spent > 0 && !appDice && (
          <TextInput
            id={`${id}-roll`}
            className="rest-roll"
            label={t('rest.roll')}
            inputMode="numeric"
            autoComplete="off"
            value={value.roll}
            onChange={(event) =>
              onChange({
                spent: value.spent,
                roll: event.currentTarget.value.replace(/[^0-9]/g, '').slice(0, 3),
              })
            }
            description={t('rest.rollHint', {
              count: value.spent,
              min: value.spent,
              max: value.spent * die,
            })}
            ref={rollInput}
            error={(value.roll !== '' || showError) && !valid ? t('rest.error.dice') : undefined}
          />
        )}
      </div>
      {value.spent > 0 && appDice && rolledAlready && (
        <p className="rest-dice-note">{t('rest.alreadyRolled', { roll: value.roll })}</p>
      )}
      {lockedHidden && <p className="rest-dice-note">{t('rest.rolledHidden')}</p>}
      {value.spent > 0 && appDice && !rolledAlready && !lockedHidden && (
        <Button
          variant="default"
          className="rest-autoroll"
          leftSection={<DiceGlyph size={22} aria-hidden="true" />}
          aria-busy={rolling || undefined}
          aria-disabled={rolling || rollsStatus === 'loading' || undefined}
          aria-describedby={`${id}-sum`}
          onClick={() => void autoRoll()}
        >
          {rolling
            ? t('rest.rolling')
            : rollsStatus === 'loading'
              ? t('rest.checking')
              : failure
                ? t('common.retry')
                : t('rest.autoRoll')}
        </Button>
      )}
      {value.spent > 0 &&
        appDice &&
        !rolledAlready &&
        !lockedHidden &&
        rollsStatus === 'failed' && (
          <p className="rest-dice-error" role="alert">
            {t('rest.logFailed')}{' '}
            <Button variant="subtle" onClick={onRetryRolls}>
              {t('common.retry')}
            </Button>
          </p>
        )}
      {failure === 'already-rolled' ? (
        // The refusal is a state, not a fault: neutral text, not an alert.
        <p className="rest-dice-note" role="status">
          {t('rest.refusedAlready')}
        </p>
      ) : (
        failure && (
          <p className="rest-dice-error" role="alert">
            {failure === 'dice-mode'
              ? t('roll.error.dice-mode')
              : failure === 'invalid'
                ? t('rest.refusedInvalid')
                : t('rest.rollFailed')}
          </p>
        )
      )}
      <p className="rest-dice-sum" id={`${id}-sum`} role="status">
        {dice && (
          <span className="rest-dice-faces">
            {`${t('rest.rolledDice', { dice: dice.values.join(' + ') })}. ${t('roll.source.app')}.`}
          </span>
        )}
        {value.spent === 0 ? t('rest.noDice') : valid ? t('rest.heal', { roll, con, heal }) : null}
        {/* RYT-126 J4-23: a die that heals past the maximum is spent for nothing: say so. */}
        {valid && room !== undefined && heal > room && (
          <span className="rest-overheal">{t('rest.overheal', { room: Math.max(0, room) })}</span>
        )}
      </p>
    </fieldset>
  )
}
