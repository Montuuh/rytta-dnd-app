import { useTranslation } from 'react-i18next'
import { signed } from '@/shared/lib/signed'
import type { Build } from '../../domain/sheet'
import {
  activeEffects,
  penalties,
  working,
  wornHitPoints,
  type Worn,
  type WornBuild,
} from '../../domain/worn'
import { useWornText } from '../equipment/worn-text'
import './active-now.css'

/**
 * RYT-291 (F2): what the character wears and is not a number of the sheet: first what goes against them, then
 * advantages, resistances, senses and charges, each with the thing it comes from.
 */
export function ActiveNow({
  build,
  raw,
  worn,
  level,
}: {
  /** With everything on. */
  build: WornBuild
  /** As it is written. */
  raw: Build
  worn: Worn
  level: number
}) {
  const { t } = useTranslation()
  const { penalty, active, names } = useWornText()
  const against = penalties(build, worn)
  const hp = wornHitPoints(raw, worn, level)
  const giving = working(worn)
    .map((entry) => entry.definition)
    .filter(({ properties: { effects } }) =>
      Boolean(effects?.hpPerLevel || effects?.abilitySet?.con || effects?.abilityBonus?.con),
    )
  const good = activeEffects(worn)
  if (against.length === 0 && good.length === 0 && hp === 0) return null
  return (
    <section className="active-now" aria-labelledby="active-now-title">
      <h2 id="active-now-title" className="panel-section-title">
        {t('worn.now')}
      </h2>
      <ul>
        {against.map((one) => {
          const { what, how } = penalty(one)
          return (
            <li key={`${one.kind}-${one.item.id}`} data-against>
              <b>{what}</b>
              <span>{[how, names([one.item])].filter(Boolean).join(' · ')}</span>
            </li>
          )
        })}
        {hp !== 0 && (
          <li>
            <b>{t('worn.hpFrom', { value: signed(hp) })}</b>
            <span>{names(giving)}</span>
          </li>
        )}
        {good.map((one) => {
          const what = active(one)
          return (
            <li key={what + one.items[0]!.id}>
              <b>{what}</b>
              <span>{names(one.items)}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
