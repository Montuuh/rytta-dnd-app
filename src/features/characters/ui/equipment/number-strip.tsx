import { useTranslation } from 'react-i18next'
import { signed } from '@/shared/lib/signed'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import type { NumberChange, WornNumbers } from '../../domain/equipment-numbers'
import { useWornText } from './worn-text'
import './number-strip.css'

/** Armour class, attack, speed and hit points as they stand, and what the last change did to them. */
export function NumberStrip({
  numbers,
  ac,
  changes,
}: {
  numbers: WornNumbers
  /** The one of the sheet, when it is set by hand. */
  ac?: number
  changes: NumberChange[]
}) {
  const { t } = useTranslation()
  const { format } = useDistanceFormat()
  const { number } = useWornText()
  const cells = [
    { key: 'ac', value: String(ac ?? numbers.ac.total) },
    { key: 'attack', value: signed(numbers.attacks[0]?.attack ?? 0) },
    { key: 'speed', value: format(numbers.speed.total) },
    { key: 'hp', value: String(numbers.hp) },
  ] as const
  return (
    <dl className="number-strip">
      {cells.map(({ key, value }) => {
        const change = changes.find((one) => one.key === key)
        const words = change && number(change)
        return (
          <div key={key} data-change={change && (change.to > change.from ? 'up' : 'down')}>
            <dt>{t(`worn.number.${key}`)}</dt>
            <dd>
              {words && <s aria-hidden="true">{words.from}</s>}
              {value}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
