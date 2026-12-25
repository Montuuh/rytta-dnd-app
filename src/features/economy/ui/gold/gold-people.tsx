import { Checkbox } from '@mantine/core'
import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { GpInput } from '@/features/inventory'
import { MINUS } from '@/shared/lib/signed'
import type { GoldRow, Person } from '../../domain/gold'
import { formatGold } from '../format'

/**
 * "Who receives it" / "Who pays": a ruled list where each row is the character, the purse before
 * and after, and, when every character gets their own amount, that amount's field. The preview is
 * the whole point: the DM sees where each purse lands before anything moves.
 */
export function GoldPeople({
  direction,
  people,
  rows,
  selected,
  split,
  each,
  onToggle,
  onEach,
  locked,
}: {
  direction: 'give' | 'charge'
  people: readonly Person[]
  rows: readonly GoldRow[]
  selected: readonly string[]
  split: 'even' | 'each'
  each: Record<string, number | null>
  onToggle: (id: string) => void
  onEach: (id: string, value: number | null) => void
  locked: boolean
}) {
  const { t, i18n } = useTranslation()
  const gp = (value: number) => t('economy.gp', { value: formatGold(value, i18n.language) })
  const byId = new Map(rows.map((row) => [row.id, row]))
  return (
    <fieldset className="eco-field">
      <legend className="eco-legend">
        {t(direction === 'give' ? 'gold.who.give' : 'gold.who.charge')}
      </legend>
      <ul className="rows">
        {people.map((person) => {
          const row = byId.get(person.id)
          const on = selected.includes(person.id)
          const moved = row && row.delta !== 0
          const short = direction === 'charge' && moved && row.after < 0
          return (
            <li key={person.id} className="gd-person" data-on={on || undefined}>
              <Checkbox
                className="eco-check"
                checked={on}
                disabled={locked}
                onChange={() => onToggle(person.id)}
                label={
                  <span className="eco-person-line">
                    <span className="eco-person-name user-copy">{person.name}</span>
                    <span className="eco-person-purse tabular" data-short={short || undefined}>
                      {moved
                        ? t('gold.purse.after', {
                            delta: `${row.delta > 0 ? '+' : MINUS}${formatGold(Math.abs(row.delta), i18n.language)}`,
                            after: formatGold(row.after, i18n.language),
                          })
                        : gp(person.gold)}
                    </span>
                  </span>
                }
              />
              {on && split === 'each' && (
                <GpInput
                  className="gd-each"
                  classNames={{ label: 'visually-hidden' }}
                  label={t('gold.eachFor', { name: person.name })}
                  placeholder="0"
                  value={each[person.id] ?? null}
                  readOnly={locked}
                  onChange={(value) => onEach(person.id, value)}
                />
              )}
              {short && row && (
                <p className="gd-short" role="note">
                  <TriangleAlert size={14} aria-hidden="true" />
                  {t('gold.missing', { missing: gp(-row.after) })}
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </fieldset>
  )
}
