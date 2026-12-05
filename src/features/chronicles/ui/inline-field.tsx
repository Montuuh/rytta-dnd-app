import { useRef, useState, type KeyboardEvent } from 'react'
import { TextInput, Textarea } from '@mantine/core'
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
  multiline,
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
  /** Several lines: Enter starts a new line, Ctrl or Cmd with Enter saves. */
  multiline?: boolean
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
  if (editing) {
    const props = {
      className: `chr-inline-input ${className ?? ''}`,
      'aria-label': label,
      value: draft,
      maxLength: max,
      autoFocus: true,
      onBlur: () => close(true),
      // Escape restores the value here; the sheet around it stays open.
      'data-mantine-stop-propagation': true,
    }
    const keys = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.key === 'Enter' && (!multiline || event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        close(true)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close(false)
      }
    }
    return multiline ? (
      <Textarea
        {...props}
        autosize
        minRows={3}
        placeholder={empty}
        // The caret waits at the end, where a new sentence goes.
        onFocus={(event) => {
          const end = event.currentTarget.value.length
          event.currentTarget.setSelectionRange(end, end)
        }}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={keys}
      />
    ) : (
      <TextInput
        {...props}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={keys}
      />
    )
  }
  return (
    <button
      ref={button}
      type="button"
      className={`chr-inline${value ? '' : ' is-empty'}${multiline ? ' is-multiline' : ''} ${className ?? ''}`}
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
