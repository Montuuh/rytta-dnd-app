import { useTranslation } from 'react-i18next'
import { RarityMark } from '@/shared/ui/rarity-mark'
import type { AllotmentRow } from '../domain/engine'

/**
 * Magic items per rarity as pips (hand-built, like the spendable-use pips): a filled circle for
 * each item held within the allotment, an empty ring for each still due, a diamond for each held
 * ahead of time. The count is written beside the pips, so the shapes only repeat it.
 */
export function MagicAllotment({ rows }: { rows: AllotmentRow[] }) {
  const { t } = useTranslation()
  const shown = rows.filter((row) => row.due > 0 || row.held > 0)
  if (shown.length === 0) return <p className="tr-note user-copy">{t('economy.magic.none')}</p>
  return (
    <ul className="tr-pips">
      {shown.map((row) => {
        const within = Math.min(row.held, row.due)
        const over = Math.max(0, row.held - row.due)
        const empty = Math.max(0, row.due - row.held)
        return (
          <li key={row.rarity} className="tr-pip-row" data-over={over > 0 || undefined}>
            <RarityMark rarity={row.rarity} />
            <span className="tr-pip-marks" aria-hidden="true">
              {Array.from({ length: within }, (_, i) => (
                <i key={`on${i}`} className="tr-pip" data-kind="held" />
              ))}
              {Array.from({ length: empty }, (_, i) => (
                <i key={`off${i}`} className="tr-pip" data-kind="due" />
              ))}
              {Array.from({ length: over }, (_, i) => (
                <i key={`over${i}`} className="tr-pip" data-kind="over" />
              ))}
            </span>
            <span className="tr-pip-count tabular">
              {t('economy.magic.of', { held: row.held, due: row.due })}
              {over > 0 && <strong>{`, ${t('economy.magic.over', { count: over })}`}</strong>}
              {empty > 0 && `, ${t('economy.magic.missing', { count: empty })}`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
