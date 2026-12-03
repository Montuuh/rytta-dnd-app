import { useRef, useState } from 'react'
import { TextInput } from '@mantine/core'
import { useTranslation } from 'react-i18next'

/**
 * A value written in place: it reads as text, and a tap or Enter turns it into a field. Enter or
 * leaving the field saves; Escape puts the old value back without closing the sheet around it.
 */
export function InlineField({
  label,
  value,
  empty,
  max,
  required,
  bare,
  className,
  onSave,
}: {
  label: string
  value: string
  empty: string
  max: number
  required?: boolean
  /** The value names itself (a heading): the button reads as the value alone. */
  bare?: boolean
  className?: string
  onSave: (value: string) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const closing = useRef(false)
  const button = useRef<HTMLButtonElement>(null)
  const close = (keep: boolean) => {
    if (closing.current) return
    closing.current = true
    setEditing(false)
    const next = draft.trim()
    if (keep && next !== value && (next || !required)) void onSave(next)
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }))
  }
  if (editing)
    return (
      <TextInput
        className={`chr-inline-input ${className ?? ''}`}
        aria-label={label}
        value={draft}
        maxLength={max}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => close(true)}
        // Escape restores the value here; the sheet around it stays open.
        data-mantine-stop-propagation
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            close(true)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            close(false)
          }
        }}
      />
    )
  return (
    <button
      ref={button}
      type="button"
      className={`chr-inline${value ? '' : ' is-empty'} ${className ?? ''}`}
      aria-label={bare ? undefined : t('chronicles.editField', { label, value: value || empty })}
      onClick={() => {
        closing.current = false
        setDraft(value)
        setEditing(true)
      }}
    >
      <span className="user-copy">{value || empty}</span>
    </button>
  )
}
