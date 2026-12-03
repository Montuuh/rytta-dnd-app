import { useEffect, useRef, useState } from 'react'
import { ActionIcon } from '@mantine/core'
import { Minus, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * A numeric stepper of two 44px Mantine icon buttons around the value (the party level control's
 * pattern). The value is written, not a slider, so the exact number is always readable.
 */
export function Stepper({
  name,
  labelledBy,
  disabled = false,
  repeat = false,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  name: string
  /** An element that names the group (its label); `name` still words the two buttons. */
  labelledBy?: string
  disabled?: boolean
  /** Holding a button keeps stepping (a long range such as -75..300). Off by default. */
  repeat?: boolean
  value: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  const move = (direction: 1 | -1) =>
    onChange(Math.min(max, Math.max(min, Math.round((value + direction * step) * 100) / 100)))
  // Press and hold: the first step comes with the press, the rest repeat from the latest value.
  const latest = useRef({ value, onChange })
  useEffect(() => {
    latest.current = { value, onChange }
  })
  const timers = useRef<{ wait?: number; tick?: number; held: boolean }>({ held: false })
  // While held, the steps are not announced one by one (a screen reader would queue every value).
  const [holding, setHolding] = useState(false)
  const stop = () => {
    window.clearTimeout(timers.current.wait)
    window.clearInterval(timers.current.tick)
    setHolding(false)
  }
  useEffect(() => stop, [])
  const hold = (direction: 1 | -1) => (event: React.PointerEvent) => {
    if (!repeat || event.button !== 0) return
    timers.current.held = false
    stop()
    timers.current.wait = window.setTimeout(() => {
      timers.current.held = true
      setHolding(true)
      timers.current.tick = window.setInterval(() => {
        const { value: current, onChange: change } = latest.current
        const next = Math.min(
          max,
          Math.max(min, Math.round((current + direction * step) * 100) / 100),
        )
        if (next === current) stop()
        else change(next)
      }, 90)
    }, 450)
  }
  // A click that ends a long press must not step once more.
  const click = (direction: 1 | -1) => () => {
    if (timers.current.held) {
      timers.current.held = false
      return
    }
    move(direction)
  }
  const release = repeat
    ? {
        onPointerUp: stop,
        onPointerLeave: stop,
        onPointerCancel: stop,
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      }
    : {}
  return (
    <div
      className="tr-stepper"
      role="group"
      {...(labelledBy ? { 'aria-labelledby': labelledBy } : { 'aria-label': name })}
    >
      <ActionIcon
        variant="subtle"
        size={44}
        radius={0}
        aria-label={t('economy.sheet.decrease', { name })}
        disabled={disabled || value <= min}
        onClick={click(-1)}
        onPointerDown={hold(-1)}
        {...release}
      >
        <Minus size={18} aria-hidden="true" />
      </ActionIcon>
      <output className="tr-stepper-value tabular" aria-live={holding ? 'off' : 'polite'}>
        {format(value)}
      </output>
      <ActionIcon
        variant="subtle"
        size={44}
        radius={0}
        aria-label={t('economy.sheet.increase', { name })}
        disabled={disabled || value >= max}
        onClick={click(1)}
        onPointerDown={hold(1)}
        {...release}
      >
        <Plus size={18} aria-hidden="true" />
      </ActionIcon>
    </div>
  )
}
