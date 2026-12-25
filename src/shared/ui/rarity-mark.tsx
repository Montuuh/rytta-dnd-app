import { useTranslation } from 'react-i18next'
import { gemCuts, type RarityKey } from './rarity'
import './rarity-mark.css'

/**
 * A cut stone in the rarity's colour and its word. Where there is no room `iconOnly` hides the word
 * from sight, never from a screen reader; inside a control with its own name, the name says it.
 */
export function RarityMark({
  rarity,
  iconOnly = false,
  className,
}: {
  rarity: RarityKey
  iconOnly?: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const cut = gemCuts[rarity]
  const word = t(`inventory.rarity.${rarity}`)
  return (
    <span
      className={className ? `rarity-mark ${className}` : 'rarity-mark'}
      data-rarity={rarity}
      title={iconOnly ? word : undefined}
    >
      <svg viewBox="-1 -1 18 18" aria-hidden="true" focusable="false">
        <path className="rarity-mark-stone" d={cut.outline} />
        <path className="rarity-mark-light" d={cut.light} />
        <path className="rarity-mark-edge" d={`${cut.facets}${cut.outline}`} />
      </svg>
      <span className={iconOnly ? 'visually-hidden' : undefined}>{word}</span>
    </span>
  )
}
