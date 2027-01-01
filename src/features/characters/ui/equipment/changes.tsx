import { useTranslation } from 'react-i18next'
import type { NumberChange } from '../../domain/equipment-numbers'
import { useWornText } from './worn-text'
import './changes.css'

/** What a change of equipment does to the numbers: "CA 21 → 18". */
export function Changes({ changes }: { changes: NumberChange[] }) {
  const { t } = useTranslation()
  const { number } = useWornText()
  if (changes.length === 0) return null
  return (
    <span className="worn-changes">
      {changes.map((change) => {
        const words = number(change)
        return (
          <span key={change.key} data-way={change.to > change.from ? 'up' : 'down'}>
            <span aria-hidden="true">
              {words.name} {words.from} → {words.to}
            </span>
            <span className="visually-hidden">{t('worn.number.change', words)}</span>
          </span>
        )
      })}
    </span>
  )
}
