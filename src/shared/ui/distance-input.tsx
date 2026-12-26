import { NumberInput } from '@mantine/core'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { distanceStep, fromFeet } from '@/shared/lib/distance'
import { wholeFeet } from '@/shared/lib/distance-input'
import { useDistanceField } from '@/shared/lib/use-distance-field'
import { sayRefusal } from './refusal'

/**
 * RYT-262: a distance typed in the reader's unit and stored in whole feet. A value that is not
 * whole feet, or past `max`, is refused with a message on leaving the field. A `required` field
 * then has the value it had before the typing, never the start of what was refused ("3" of "31");
 * an optional one keeps the text and holds `null`, so a form that needs the value cannot be saved
 * with the previous one unnoticed.
 */
export function DistanceInput({
  label,
  feet,
  onChange,
  max,
  required = false,
  withAsterisk,
  error,
}: {
  /** Without the unit, which the field adds. */
  label: string
  feet: number | null
  onChange: (feet: number | null) => void
  /** In feet. */
  max: number
  required?: boolean
  withAsterisk?: boolean
  error?: string
}) {
  const { t } = useTranslation()
  const { unit, separator, label: named, notWhole, format } = useDistanceField()
  const written = () => (feet === null ? '' : fromFeet(feet, unit))
  const [raw, setRaw] = useState<number | string>(written)
  const [seen, setSeen] = useState({ feet, unit })
  const [refusal, setRefusal] = useState<string | null>(null)
  const [left, setLeft] = useState(false)
  const held = useRef(feet)
  const wrapper = useRef<HTMLDivElement>(null)
  // An outside change or another unit replaces the text; the field's own edits keep what was typed.
  if (seen.feet !== feet || seen.unit !== unit) {
    setSeen({ feet, unit })
    setRaw(written())
    setRefusal(null)
  }
  const emit = (next: number | null) => {
    if (next === feet) return
    setSeen({ feet: next, unit })
    onChange(next)
  }
  const leave = () => {
    if (!left && refusal)
      sayRefusal(() => wrapper.current?.querySelector('.mantine-InputWrapper-error') ?? null)
    setLeft(true)
    if (required) setRaw(written())
  }
  return (
    <NumberInput
      hideControls
      wrapperProps={{ ref: wrapper }}
      label={named(label)}
      withAsterisk={withAsterisk}
      min={0}
      step={distanceStep(unit)}
      clampBehavior="none"
      allowNegative={false}
      decimalScale={1}
      decimalSeparator={separator}
      inputMode="decimal"
      value={raw}
      error={(left && refusal) || error}
      onChange={(next) => {
        setRaw(next)
        setLeft(false)
        const value = typeof next === 'number' ? next : next.trim() === '' ? null : Number(next)
        if (value === null || !Number.isFinite(value)) {
          setRefusal(null)
          emit(required ? held.current : null)
          return
        }
        const whole = wholeFeet(value, unit)
        const reason =
          value > fromFeet(max, unit)
            ? t('amount.max', { value: format(max) })
            : whole === null
              ? notWhole(value)
              : null
        setRefusal(reason)
        if (reason === null) emit(whole)
        else emit(required ? held.current : null)
      }}
      onFocus={() => {
        held.current = feet
      }}
      onBlur={leave}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || left || !refusal) return
        // Enter would go on with the form without leaving the field.
        event.preventDefault()
        leave()
      }}
    />
  )
}
