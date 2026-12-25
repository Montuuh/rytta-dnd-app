import { useRef, useState, type ReactNode } from 'react'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { attemptFor, useAppRoll } from '@/features/dice'
import { newRequestId } from '@/shared/lib/request-id'
import { coinKey, type RewardCoin, type RewardReady } from '../../domain/reward'
import { amount } from './format'
import { DiceGlyph } from '@/shared/ui/glyphs/drawings/dice'

/** A roll that is still the one for these dice: a new moment or a new party changes the dice. */
export type Rolled = { key: string; total: number; gold: number }

/** The plain words for a moment that does not pay what a medium fight pays. */
const weighted = ['low', 'high', 'minorQuest', 'majorQuest', 'arcEnd'] as const

/**
 * The range as a short ruled scale from the least the dice can give to the most, so the band and a
 * roll land where they truly sit: the band from x0.75 to x1.25, the middle marked with a notch and
 * the roll as a token. The range sentence says everything, so the scale is hidden from assistive tech.
 */
function RangeScale({ coin, rolledGold }: { coin: RewardCoin; rolledGold: number | null }) {
  const { dice } = coin
  const min = dice.count * dice.multiplier + dice.flat
  const max = dice.count * dice.sides * dice.multiplier + dice.flat
  const span = Math.max(1, max - min)
  const at = (value: number) => Math.min(100, Math.max(0, ((value - min) / span) * 100))
  return (
    <div className="rw-scale" aria-hidden="true">
      <div className="rw-scale-line">
        <span
          className="rw-scale-band"
          style={{ left: `${at(coin.low)}%`, width: `${at(coin.high) - at(coin.low)}%` }}
        />
        <span className="rw-scale-mid" style={{ left: `${at(coin.mid)}%` }} />
        {rolledGold !== null && (
          <span className="rw-scale-roll" style={{ left: `${at(rolledGold)}%` }} />
        )}
      </div>
    </div>
  )
}

/**
 * The answer: the figure in the serif, the range in words with its scale, the dice with the same
 * mean right under it, and why. Rolling goes through Rytta dice (the server rolls and logs it);
 * the rolled amount replaces the suggested one as the figure to copy or give.
 */
export function RewardResult({
  campaignId,
  coin,
  rolled,
  onRolled,
  onReset,
  copyAction,
  copyNote,
}: {
  campaignId: string
  coin: RewardCoin
  rolled: Rolled | null
  onRolled: (rolled: Rolled) => void
  onReset: () => void
  /** The quiet "Copy" beside the figure. */
  copyAction: ReactNode
  /** What copying said: spoken from the figure's live region, shown only when it failed. */
  copyNote: { text: string; failed: boolean } | null
}) {
  const { t, i18n } = useTranslation()
  const appRoll = useAppRoll(campaignId)
  const attempt = useRef<ReturnType<typeof attemptFor> | null>(null)
  const [rolling, setRolling] = useState(false)
  const [failed, setFailed] = useState(false)
  const rollButton = useRef<HTMLButtonElement>(null)
  const n = (value: number) => amount(value, i18n.language)
  const { dice } = coin
  const live = rolled && rolled.key === coinKey(coin) ? rolled : null
  const formula =
    dice.multiplier === 1
      ? t('reward.dice.plain', { dice: dice.expression })
      : t('reward.dice.times', { dice: dice.expression, multiplier: n(dice.multiplier) })

  // Back to the suggestion removes this button: focus goes to Roll, the control it replaces.
  const back = () => {
    onReset()
    requestAnimationFrame(() => rollButton.current?.focus())
  }

  const roll = async () => {
    if (rolling) return
    setRolling(true)
    setFailed(false)
    // A retry after a failure repeats the request, so a roll that was made is returned, not remade.
    attempt.current = attemptFor(attempt.current, dice.expression, newRequestId)
    try {
      const stored = await appRoll(
        { kind: 'custom', label: t('reward.dice.label'), expression: dice.expression },
        null,
        attempt.current.id,
      )
      attempt.current = null
      onRolled({ key: coinKey(coin), total: stored.total, gold: stored.total * dice.multiplier })
    } catch {
      setFailed(true)
    } finally {
      setRolling(false)
    }
  }

  return (
    <section className="rw-result" aria-labelledby="rw-middle-label">
      {/* One announcement per change: the figure is the only live region of the result. */}
      <div className="rw-figure">
        <div className="rw-figure-text" role="status">
          <p id="rw-middle-label" className="rw-caption">
            {t(live ? 'reward.rolledCaption' : 'reward.middle')}
          </p>
          <p className="rw-big tabular" data-rolled={live ? '' : undefined}>
            <span>{n(live ? live.gold : coin.mid)}</span>
            <span className="rw-unit">{t('reward.unit')}</span>
          </p>
          <p className="rw-range tabular">
            {t(live ? 'reward.rangeSuggested' : 'reward.range', {
              low: n(coin.low),
              high: n(coin.high),
            })}
          </p>
          {rolling && <span className="visually-hidden">{t('reward.dice.rolling')}</span>}
          {copyNote && (
            <p className={copyNote.failed ? 'rw-copy-note' : 'rw-copy-note visually-hidden'}>
              {copyNote.text}
            </p>
          )}
        </div>
        {copyAction}
      </div>
      <RangeScale coin={coin} rolledGold={live ? live.gold : null} />

      <div className="rw-dice">
        <DiceGlyph size={22} aria-hidden="true" className="rw-dice-icon" />
        <p className="rw-dice-line">
          <span>{t('reward.dice.or')}</span> <strong className="tabular">{formula}</strong>
        </p>
        {/* Busy, not disabled: the focused button keeps focus while the server rolls. */}
        <Button
          ref={rollButton}
          variant="default"
          aria-disabled={rolling || undefined}
          aria-busy={rolling || undefined}
          onClick={() => void roll()}
        >
          {live ? t('reward.dice.rollAgain') : t('reward.dice.roll')}
        </Button>
      </div>
      <div className="rw-dice-result">
        {live && !rolling && (
          <>
            <p className="rw-rolled tabular">
              {dice.multiplier === 1
                ? t('reward.dice.rolledPlain', { gold: n(live.gold) })
                : t('reward.dice.rolledTimes', {
                    total: n(live.total),
                    multiplier: n(dice.multiplier),
                    gold: n(live.gold),
                  })}
            </p>
            <Button variant="subtle" size="compact-md" onClick={back}>
              {t('reward.dice.back')}
            </Button>
          </>
        )}
        {failed && !rolling && (
          <p className="rw-fail" role="alert">
            {t('reward.dice.failed')}
          </p>
        )}
      </div>
    </section>
  )
}

/** Why the figure is what it is: the gap, the rewards left and, when it is not 1, the moment's weight. */
export function RewardBasis({ plan }: { plan: RewardReady }) {
  const { t, i18n } = useTranslation()
  const weight = weighted.find((moment) => moment === plan.moment)
  return (
    <p className="rw-basis">
      {t('reward.basis', {
        count: plan.rewardsLeft,
        gap: amount(plan.gapGp, i18n.language),
        level: plan.nextLevel,
      })}
      {weight && ` ${t(`reward.weight.${weight}`)}`}
    </p>
  )
}
