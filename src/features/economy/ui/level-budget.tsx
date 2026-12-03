import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Budget } from '../domain/engine'
import { useFindingText } from './use-finding-text'

/**
 * The level budget: what the party holds against the next level's target for its active
 * characters, the gap and the rewards left. A hand-built linear meter like the purses'. Above the
 * target the bar grows to hold both: a notch marks the target and the excess is hatched past it,
 * with a sentence, so the overshoot is never told by colour alone.
 */
export function LevelBudget({ budget }: { budget: Budget }) {
  const { t } = useTranslation()
  const { gp } = useFindingText()
  const current = Math.round(budget.currentGp)
  const target = Math.round(budget.targetGp)
  const gap = Math.round(budget.gapGp)
  const over = gap < 0
  const top = Math.max(1, current, target)
  const line = t(over ? 'economy.budget.lineOver' : 'economy.budget.line', {
    current: gp(current),
    target: gp(target),
  })
  return (
    <div className="tr-budget">
      <p className="tr-budget-line tabular">{line}</p>
      <div
        className="tr-meter"
        data-over={over || undefined}
        role="meter"
        aria-label={t('economy.budget.aria', { level: budget.nextLevel })}
        aria-valuemin={0}
        aria-valuemax={top}
        aria-valuenow={current}
        aria-valuetext={line}
      >
        <span
          className="tr-meter-fill"
          style={{ width: `${(Math.min(current, target) / top) * 100}%` }}
        />
        {over && (
          <span
            className="tr-meter-excess"
            style={{
              left: `${(target / top) * 100}%`,
              width: `${((current - target) / top) * 100}%`,
            }}
          />
        )}
        {over && <span className="tr-meter-target" style={{ left: `${(target / top) * 100}%` }} />}
      </div>
      <p className="tr-budget-left" data-over={over || undefined}>
        {over && <Check size={14} aria-hidden="true" />}
        {over
          ? t('economy.budget.over', { over: gp(-gap) })
          : t('economy.budget.left', { gap: gp(gap), count: budget.rewardsLeft })}
      </p>
    </div>
  )
}
