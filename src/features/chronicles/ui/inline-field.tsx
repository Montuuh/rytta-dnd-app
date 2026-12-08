import { useRef, useState, type KeyboardEvent } from 'react'
import { Autocomplete, TagsInput, Text, TextInput, Textarea } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { fold, snapGroup } from '../domain/chronicle'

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
  numeric,
  suggestions,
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
  /** An episode number: digits only, empty for none. */
  numeric?: boolean
  /** P1 A: names already in use (with how many people have each) to pick or to type past. */
  suggestions?: readonly { name: string; count: number }[]
  className?: string
  onSave: (value: string) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  // M1: what is being saved shows in place; a failed save reopens the field with it and the error.
  const [pending, setPending] = useState<string | null>(null)
  const [failedSave, setFailedSave] = useState(false)
  const closing = useRef(false)
  const button = useRef<HTMLButtonElement>(null)
  const close = (keep: boolean, picked?: string) => {
    if (closing.current) return
    closing.current = true
    setEditing(false)
    // M8: a place or faction typed in another case or without accents keeps the spelling in use.
    const typed = (picked ?? draft).trim()
    const next = suggestions ? snapGroup(typed, suggestions) : typed
    if (keep && next !== value && (next || !required)) {
      setPending(next)
      onSave(next).then(
        () => {
          setPending(null)
          setFailedSave(false)
        },
        () => {
          setPending(null)
          setDraft(next)
          setFailedSave(true)
          closing.current = false
          setEditing(true)
        },
      )
    } else setFailedSave(false)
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
      error: failedSave ? t('chronicles.fieldUnsaved') : undefined,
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
    if (suggestions) {
      const counts = new Map(suggestions.map((item) => [item.name, item.count]))
      // Enter on a highlighted suggestion keeps the suggestion, not the letters typed so far.
      const pick = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter' && event.currentTarget.getAttribute('aria-activedescendant'))
          return
        keys(event)
      }
      return (
        <Autocomplete
          {...props}
          data={suggestions
            .filter((item) => fold(item.name) !== fold(value) && fold(item.name) !== fold(draft))
            .map((item) => item.name)}
          limit={8}
          comboboxProps={{ withinPortal: true }}
          renderOption={({ option }) => (
            <span className="chr-suggest">
              <span className="user-copy">{option.value}</span>
              <Text component="span" size="sm" c="dimmed">
                {counts.get(option.value)}
              </Text>
            </span>
          )}
          onFocus={(event) => event.currentTarget.select()}
          onChange={setDraft}
          onOptionSubmit={(picked) => close(true, picked)}
          onKeyDown={pick}
        />
      )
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
        inputMode={numeric ? 'numeric' : undefined}
        onChange={(event) =>
          setDraft(
            numeric
              ? event.currentTarget.value.replace(/\D/g, '').slice(0, 3)
              : event.currentTarget.value,
          )
        }
        onKeyDown={keys}
      />
    )
  }
  const shown = pending ?? value
  return (
    <button
      ref={button}
      type="button"
      className={`chr-inline${shown ? '' : ' is-empty'}${multiline ? ' is-multiline' : ''} ${className ?? ''}`}
      aria-label={bare ? undefined : t('chronicles.editField', { label, value: shown || empty })}
      aria-busy={pending !== null || undefined}
      onClick={() => {
        closing.current = false
        setFailedSave(false)
        setDraft(shown)
        setEditing(true)
      }}
    >
      <span className="user-copy">{shown || empty}</span>
    </button>
  )
}

/**
 * P1 A: the aliases as tags: each one added with Enter or a comma and taken away with its ×,
 * saved when the field is left. Escape puts the old list back.
 */
export function InlineTags({
  label,
  value,
  empty,
  max,
  maxLength,
  onSave,
}: {
  label: string
  value: readonly string[]
  empty: string
  max: number
  maxLength: number
  onSave: (value: string[]) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<string[]>([...value])
  // The alias still being typed: leaving the field keeps it too, as on a phone nobody presses Enter.
  const [typing, setTyping] = useState('')
  const [pending, setPending] = useState<string[] | null>(null)
  const [failedSave, setFailedSave] = useState(false)
  const closing = useRef(false)
  const button = useRef<HTMLButtonElement>(null)
  const close = (keep: boolean) => {
    if (closing.current) return
    closing.current = true
    setEditing(false)
    const typed = typing.trim()
    const next = typed && !draft.includes(typed) && draft.length < max ? [...draft, typed] : draft
    if (keep && next.join('|') !== value.join('|')) {
      setPending(next)
      onSave(next).then(
        () => {
          setPending(null)
          setFailedSave(false)
        },
        () => {
          setPending(null)
          setDraft(next)
          setTyping('')
          setFailedSave(true)
          closing.current = false
          setEditing(true)
        },
      )
    } else setFailedSave(false)
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }))
  }
  if (editing)
    return (
      <TagsInput
        className="chr-inline-input"
        aria-label={label}
        value={draft}
        onChange={setDraft}
        searchValue={typing}
        onSearchChange={setTyping}
        maxTags={max}
        splitChars={[',']}
        acceptValueOnBlur
        clearable={false}
        autoFocus
        data-mantine-stop-propagation
        error={failedSave ? t('chronicles.fieldUnsaved') : undefined}
        onBlur={() => close(true)}
        maxLength={maxLength}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            close(false)
          }
        }}
      />
    )
  const text = (pending ?? value).join(', ')
  return (
    <button
      ref={button}
      type="button"
      className={`chr-inline${text ? '' : ' is-empty'}`}
      aria-label={t('chronicles.editField', { label, value: text || empty })}
      aria-busy={pending !== null || undefined}
      onClick={() => {
        closing.current = false
        setFailedSave(false)
        setDraft([...(pending ?? value)])
        setTyping('')
        setEditing(true)
      }}
    >
      <span className="user-copy">{text || empty}</span>
    </button>
  )
}
