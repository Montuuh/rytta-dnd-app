import type { ReactNode } from 'react'
import { ActionIcon } from '@mantine/core'
import { X } from 'lucide-react'

/** One thing being handed out, or the gold: what it is, how much, and under it where it goes. */
export function LootLineFrame({
  className,
  disabled,
  picture,
  name,
  each,
  amount,
  removeLabel,
  onRemove,
  children,
}: {
  className?: string
  disabled?: boolean
  picture: ReactNode
  name: string
  /** Said when each of several destinations gets the amount. */
  each: string | null
  amount: ReactNode
  removeLabel: string
  onRemove: () => void
  children: ReactNode
}) {
  return (
    <fieldset className={`loot-line${className ? ` ${className}` : ''}`} disabled={disabled}>
      <legend className="visually-hidden">{name}</legend>
      <div className="loot-line-head">
        <div className="loot-line-what">
          {picture}
          <span className="loot-line-text">
            <span className="loot-line-name user-copy" aria-hidden="true">
              {name}
            </span>
            {each && <span className="loot-line-each">{each}</span>}
          </span>
        </div>
        <div className="loot-line-amount">
          {amount}
          <ActionIcon
            className="loot-line-remove"
            variant="subtle"
            size={44}
            aria-label={removeLabel}
            onClick={onRemove}
          >
            <X size={18} aria-hidden="true" />
          </ActionIcon>
        </div>
      </div>
      {children}
    </fieldset>
  )
}
