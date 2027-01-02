import { EyeClosed } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { gemCuts, type RarityKey } from './rarity'
import './rarity-mark.css'

/**
 * A cut stone in the rarity's colour and its word. Where there is no room `iconOnly` hides the word
 * from sight, never from a screen reader; inside a control with its own name, the name says it.
 */
export function RarityMark({
  rarity,
  sealed = false,
  iconOnly = false,
  className,
}: {
  rarity: RarityKey
  /** RYT-293: nobody knows what it is, its rarity neither. */
  sealed?: boolean
  iconOnly?: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const cut = gemCuts[rarity]
  const word = t(sealed ? 'secret.unidentified' : `inventory.rarity.${rarity}`)
  return (
    <span
      className={className ? `rarity-mark ${className}` : 'rarity-mark'}
      data-rarity={sealed ? 'common' : rarity}
      title={iconOnly ? word : undefined}
    >
      {sealed ? (
        <EyeClosed aria-hidden="true" />
      ) : (
        <svg viewBox="-1 -1 18 18" aria-hidden="true" focusable="false">
          <path className="rarity-mark-stone" d={cut.outline} />
          <path className="rarity-mark-light" d={cut.light} />
          <path className="rarity-mark-edge" d={`${cut.facets}${cut.outline}`} />
        </svg>
      )}
      <span className={iconOnly ? 'visually-hidden' : undefined}>{word}</span>
    </span>
  )
}
