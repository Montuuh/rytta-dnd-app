import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Input } from '@mantine/core'
import { Minus, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { sayRefusal } from '@/shared/ui/refusal'
import { useLongPress } from '@/shared/ui/use-long-press'
import { clampAmount, formatAmount, readAmount, separatorOf } from '../domain/amount'
import '@/shared/ui/amount-stepper.css'

type Edge = 'min' | 'max' | 'digits' | 'refused'

/**
 * RYT-125: the one numeric field of inventory, shops and trades. A 44px −/value/+ row whose text
 * always shows what will be applied: input past [min, max] is clamped on the spot, the clamped
 * value is written back, and a line says why ("Solo quedan 3"). Decimals use the separator of the
 * interface language ("2,5" is 2.5 in Spanish), a half-typed decimal ("12,") stays until it
 * parses, and text that is not a number is refused, never guessed at.
 *
 * `required` fields never stay empty: leaving one blank restores the last value. Without it an
 * empty field reports `null` (an optional amount).
 */
export function Stepper({
  label,
  hideLabel = false,
  value,
  onChange,
  min = 0,
  max,
  step = 1,
  decimalScale,
  placeholder,
  disabled,
  suffix,
  description,
  pad = false,
  required = false,
  refuse,
  minMessage,
  maxMessage,
  lessLabel,
  lessIcon,
  moreLabel,
  longPress = false,
  autoFocus,
  className,
}: {
  /** Names the field; with `hideLabel` it is the accessible name only. */
  label: string
  hideLabel?: boolean
  value: number | null
  onChange: (value: number | null) => void
  min?: number
  max: number
  step?: number
  decimalScale?: number
  placeholder?: string
  disabled?: boolean
  suffix?: string
  description?: ReactNode
  /** Gold: a value with decimals shows all of them once settled (35,50). */
  pad?: boolean
  required?: boolean
  /** Why a number inside the limits cannot be applied, or `null`. It is said on leaving the field,
   * which then has the value it had before the typing, not the "3" of a refused "3,1": "1" on its
   * way to "10,5" is not an error. */
  refuse?: (value: number) => string | null
  /** Why a value was lowered or raised to the edge ("Solo quedan 3"); defaults to "Máximo 999". */
  minMessage?: string
  maxMessage?: string
  lessLabel?: string
  /** What the − key shows when pressing it does something else, such as taking the line out. */
  lessIcon?: ReactNode
  moreLabel?: string
  /** Holding − or + moves by five steps. */
  longPress?: boolean
  autoFocus?: boolean
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const separator = separatorOf(i18n.language)
  const decimals = decimalScale ?? 0
  const id = useId()
  const reasonId = `${id}-reason`
  const write = (next: number | null) => formatAmount(next, separator, decimals, pad)
  const [text, setText] = useState(() => write(value))
  const [seen, setSeen] = useState(value)
  const [edge, setEdge] = useState<Edge | null>(null)
  const [touched, setTouched] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const held = useRef(value)
  const reasonLine = useRef<HTMLParagraphElement>(null)
  // An outside change (a reset, a linked field, a server clamp) replaces the text; the field's own
  // edits already match the value and keep what was typed ("2,50", "12,").
  if (seen !== value) {
    setSeen(value)
    const typed = readAmount(text, separator, decimals)
    const same =
      typed.kind === 'number' ? typed.value === value : typed.kind === 'empty' && value === null
    if (!same) setText(write(value))
  }
  const apply = (next: number | null, shown = write(next), reached: Edge | null = null) => {
    setText(shown)
    setEdge(reached)
    setRefusal(null)
    setTouched(true)
    if (next !== value) onChange(next)
  }
  const type = (raw: string) => {
    setRefusal(null)
    const reading = readAmount(raw, separator, decimals)
    if (reading.kind === 'invalid') {
      setEdge('digits')
      return
    }
    if (reading.kind === 'empty') {
      setText(raw)
      setEdge(null)
      if (!required && value !== null) onChange(null)
      return
    }
    if (reading.kind === 'incomplete') {
      // A lone "-" is only a start for fields that accept negatives.
      if (/^[\s+-]*-/.test(raw) && min >= 0) setEdge('digits')
      else {
        setText(raw)
        setEdge(null)
      }
      return
    }
    const clamped = clampAmount(reading.value, min, max, decimals)
    // A whole-number field cannot keep "2,5": it is cut to 2 and says why instead of silently.
    const cut = reading.truncated && decimals === 0
    const refused = refuse?.(clamped.value) ?? null
    if (refused) {
      setText(raw)
      setEdge(null)
      setRefusal(refused)
      if (held.current !== value) {
        setSeen(held.current)
        onChange(held.current)
      }
      return
    }
    if (clamped.limit || reading.truncated)
      apply(clamped.value, write(clamped.value), clamped.limit ?? (cut ? 'digits' : null))
    else apply(clamped.value, raw)
  }
  const settle = () => {
    if (refusal && edge !== 'refused') {
      setEdge('refused')
      sayRefusal(() => reasonLine.current)
    }
    if (value === null) {
      if (required) apply(min)
      else setText('')
      return
    }
    setText(write(value))
  }
  const nudge = (delta: number) => {
    const current = value ?? min
    const snapped = Math.round((current + delta) / step) * step
    const clamped = clampAmount(Number(snapped.toFixed(6)), min, max, decimals)
    held.current = clamped.value
    apply(clamped.value, write(clamped.value), null)
  }
  const less = useLongPress(
    () => nudge(-step),
    () => nudge(-5 * step),
  )
  const more = useLongPress(
    () => nudge(step),
    () => nudge(5 * step),
  )
  const atMin = value !== null && value <= min
  const atMax = value !== null && value >= max
  const field = label
  const reason =
    edge === 'refused'
      ? (refusal ?? '')
      : edge === 'digits'
        ? t('amount.digits')
        : edge === 'max' || (touched && atMax && maxMessage)
          ? (maxMessage ?? t('amount.max', { value: write(max) }))
          : edge === 'min'
            ? (minMessage ?? t('amount.min', { value: write(min) }))
            : ''
  const buttons = {
    less: longPress ? less : { onClick: () => nudge(-step) },
    more: longPress ? more : { onClick: () => nudge(step) },
  }
  return (
    <Input.Wrapper
      id={id}
      label={hideLabel ? undefined : label}
      description={description}
      className={`amount-stepper${className ? ` ${className}` : ''}`}
    >
      <div
        className="amount-row"
        data-disabled={disabled || undefined}
        data-edge={edge ?? undefined}
      >
        <button
          type="button"
          className="amount-step"
          disabled={disabled || (value !== null ? atMin : true)}
          aria-label={lessLabel ?? t('amount.less', { field })}
          {...buttons.less}
        >
          {lessIcon ?? <Minus size={18} aria-hidden="true" />}
        </button>
        <input
          id={id}
          className="amount-input"
          type="text"
          inputMode={decimals > 0 || min < 0 ? 'text' : 'numeric'}
          enterKeyHint="done"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          data-autofocus={autoFocus || undefined}
          aria-label={hideLabel ? label : undefined}
          aria-describedby={description ? `${id}-description ${reasonId}` : reasonId}
          aria-invalid={edge === 'digits' || undefined}
          disabled={disabled}
          placeholder={placeholder}
          value={text}
          onFocus={(event) => {
            held.current = value
            event.currentTarget.select()
          }}
          onChange={(event) => type(event.currentTarget.value)}
          onBlur={settle}
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              nudge(step)
            } else if (event.key === 'ArrowDown') {
              event.preventDefault()
              nudge(-step)
            } else if (event.key === 'Enter' && refusal && edge !== 'refused') {
              // Enter would go on with the form without leaving the field.
              event.preventDefault()
              settle()
            }
          }}
        />
        {suffix && (
          <span className="amount-suffix" aria-hidden="true">
            {suffix.trim()}
          </span>
        )}
        <button
          type="button"
          className="amount-step"
          disabled={disabled || atMax}
          aria-label={moreLabel ?? t('amount.more', { field })}
          {...buttons.more}
        >
          <Plus size={18} aria-hidden="true" />
        </button>
      </div>
      <p
        ref={reasonLine}
        id={reasonId}
        className="amount-reason"
        aria-live="polite"
        data-edge={edge ?? undefined}
      >
        {reason}
      </p>
    </Input.Wrapper>
  )
}
