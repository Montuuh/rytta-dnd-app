import { ArrowDown, ArrowUp, Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PurseStatus } from '../../domain/engine'
import { impactFor, type RewardImpact, type RewardReady } from '../../domain/reward'
import { amount } from './format'
import { ceilPower, floorPower, logAxis } from '../scale'

const icons = { below: ArrowDown, in: Check, above: ArrowUp } satisfies Record<PurseStatus, unknown>

/**
 * Where each character lands: a mini band per row in the purses' own visual language (a track, the
 * shaded band, a notch for the target, a hollow ring where the purse is now and a filled token
 * where it would be). The status is always written, so position and shape are never the only signal.
 */
export function ImpactRows({ plan, amount: given }: { plan: RewardReady; amount: number }) {
  const { t, i18n } = useTranslation()
  const split = impactFor(plan, given)
  const rows = split.rows
  const first = rows[0]
  if (!first) return null
  const gives = plan.coin !== null
  const n = (value: number) => amount(value, i18n.language)
  const min = floorPower(
    Math.min(first.lowGp / 2, ...rows.filter((row) => row.beforeGp > 0).map((r) => r.beforeGp)),
  )
  const max = ceilPower(Math.max(first.highGp * 2, ...rows.map((row) => row.afterGp)))
  const at = logAxis(Math.max(1, min), Math.max(10, max))
  const word = (status: PurseStatus) => t(`reward.impact.${status}`)
  const sentence = (row: RewardImpact) =>
    row.before === row.after || !gives
      ? t('reward.impact.stays', { status: word(row.after) })
      : t('reward.impact.moves', { from: word(row.before), to: word(row.after) })
  return (
    <section className="rw-impact" aria-labelledby="rw-impact-title">
      <h3 id="rw-impact-title" className="eco-h">
        {t(gives ? 'reward.impact.title' : 'reward.impact.titleNone')}
      </h3>
      <ul className="rw-impact-list">
        {rows.map((row) => {
          const Icon = icons[row.after]
          return (
            <li key={row.id} className="rw-impact-row" data-status={row.after}>
              <div className="rw-impact-head">
                <span className="rw-impact-name user-copy">{row.name}</span>
                {gives && (
                  <span className="rw-impact-gain tabular">
                    {t('reward.impact.each', {
                      value: n(split.each),
                    })}
                  </span>
                )}
              </div>
              <div
                className="eco-bed"
                role="img"
                aria-label={t('reward.impact.bed', {
                  name: row.name,
                  before: n(Math.round(row.beforeGp)),
                  after: n(Math.round(row.afterGp)),
                  low: n(Math.round(row.lowGp)),
                  high: n(Math.round(row.highGp)),
                })}
              >
                <span
                  className="eco-bed-band"
                  style={{
                    left: `${at(row.lowGp)}%`,
                    width: `${at(row.highGp) - at(row.lowGp)}%`,
                  }}
                />
                <span className="eco-bed-target" style={{ left: `${at(row.targetGp)}%` }} />
                {gives &&
                  Math.abs(at(Math.max(1, row.beforeGp)) - at(Math.max(1, row.afterGp))) > 5 && (
                    <span
                      className="eco-bed-before"
                      style={{ left: `${at(Math.max(1, row.beforeGp))}%` }}
                    />
                  )}
                <span
                  className="eco-bed-token"
                  style={{ left: `${at(Math.max(1, row.afterGp))}%` }}
                />
              </div>
              <p className="rw-impact-status">
                <Icon size={14} aria-hidden="true" />
                {sentence(row)}
              </p>
            </li>
          )
        })}
      </ul>
      {gives && split.remainder > 0 && (
        <p className="rw-budget">
          {t('reward.impact.remainder', { count: split.remainder, value: n(split.remainder) })}
        </p>
      )}
      {gives && (
        <p className="rw-budget" data-over={split.budgetAfterGp < 0 ? '' : undefined}>
          {split.budgetAfterGp < 0
            ? t('reward.impact.budgetOver', {
                over: n(-split.budgetAfterGp),
                level: plan.nextLevel,
              })
            : t('reward.impact.budget', {
                gap: n(split.budgetAfterGp),
                level: plan.nextLevel,
              })}
        </p>
      )}
    </section>
  )
}
