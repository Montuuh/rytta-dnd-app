import type { ReactNode } from 'react'
import { UnstyledButton } from '@mantine/core'
import { ChevronRight } from 'lucide-react'
import '@/shared/ui/rows.css'
import './way-rows.css'

/** Ways to go on, a ruled line each: they read as choices, not as buttons. */
export function WayRows({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="rows" role={label ? 'group' : undefined} aria-label={label}>
      {children}
    </div>
  )
}

export function WayRow({
  icon,
  title,
  hint,
  autoFocus = false,
  onClick,
}: {
  icon: ReactNode
  title: string
  hint: string
  autoFocus?: boolean
  onClick: () => void
}) {
  return (
    <div className="rows-line">
      <UnstyledButton
        type="button"
        className="rows-press way-row"
        data-autofocus={autoFocus || undefined}
        onClick={onClick}
      >
        <span className="rows-face way-row-icon">{icon}</span>
        <span className="rows-words">
          <span className="way-row-title">{title}</span>
          <span className="rows-note">{hint}</span>
        </span>
        <ChevronRight size={20} aria-hidden="true" className="way-row-go" />
      </UnstyledButton>
    </div>
  )
}
