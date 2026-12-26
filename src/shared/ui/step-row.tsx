import type { ReactNode, Ref } from 'react'
import { Minus, Plus } from 'lucide-react'
import { useLongPress } from './use-long-press'
import './amount-stepper.css'

/** One key of a stepper. `aria-disabled` and not `disabled`: the keyboard stays on a key that reaches
 * its end or waits for the server. */
export function StepKey({
  by,
  label,
  off,
  title,
  onStep,
  onHold = onStep,
  ref,
}: {
  by: -1 | 1
  label: string
  off?: boolean
  title?: string
  onStep: () => void
  /** A press that is held, instead of `onStep`. */
  onHold?: () => void
  ref?: Ref<HTMLButtonElement>
}) {
  const press = useLongPress(
    () => !off && onStep(),
    () => !off && onHold(),
  )
  const Icon = by < 0 ? Minus : Plus
  return (
    <button
      ref={ref}
      type="button"
      className="amount-step"
      aria-label={label}
      aria-disabled={off || undefined}
      title={title}
      {...press}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  )
}

type StepRowKey = Omit<Parameters<typeof StepKey>[0], 'by'>

/** The one stepper of the application for what is not typed: a hollow with the value between its two
 * keys. `children` replaces the value (a meter, a field). */
export function StepRow({
  label,
  less,
  more,
  value,
  className,
  children,
}: {
  /** Names the group; without it, whoever holds it does. */
  label?: string
  less: StepRowKey
  more: StepRowKey
  value?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <div
      className={className ? `amount-row step-row ${className}` : 'amount-row step-row'}
      role={label ? 'group' : undefined}
      aria-label={label}
    >
      <StepKey by={-1} {...less} />
      {children ?? (
        // Not an <output>: a page has several, and its status is another line.
        <span className="amount-value" aria-live="polite" aria-atomic="true">
          {value}
        </span>
      )}
      <StepKey by={1} {...more} />
    </div>
  )
}
