import { useId, useRef, useState, type FormEvent } from 'react'
import { Button, PinInput, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { JOIN_ALPHABET, JOIN_CODE_LENGTH } from '../../domain/join-code'
import { codeFromInput } from '../../domain/join-view'
import './join.css'

/** One character of the alphabet, in either case: what the boxes accept while typing. */
const typed = new RegExp(`^[${JOIN_ALPHABET}${JOIN_ALPHABET.toLowerCase()}]+$`)

/**
 * RYT-245 (I4, I7): six boxes in two groups of three and the filled "Unirme". Typing is upper
 * case from the code's alphabet; pasting `K7M 2QX`, `k7m-2qx` or the whole table link fills them.
 * `onCode` receives a complete code; the screen around it decides where it goes.
 */
export function JoinCodeForm({
  onCode,
  initial = '',
  error,
  autoFocus = false,
}: {
  onCode: (code: string) => void
  initial?: string
  /** A message from the screen (a malformed link), shown until the code is typed again. */
  error?: string
  /** Inside a sheet or dialog: the first box takes focus when it opens. */
  autoFocus?: boolean
}) {
  const { t } = useTranslation()
  const labelId = useId()
  const errorId = useId()
  const [value, setValue] = useState(() => codeFromInput(initial))
  const [short, setShort] = useState(false)
  const [edited, setEdited] = useState(false)
  const first = useRef<HTMLInputElement>(null)
  const message = short ? t('join.code.short') : edited ? undefined : error
  const change = (next: string) => {
    setValue(codeFromInput(next))
    setShort(false)
    setEdited(true)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (value.length === JOIN_CODE_LENGTH) onCode(value)
    else {
      setShort(true)
      first.current?.closest('.join-pin')?.querySelectorAll('input')[value.length]?.focus()
    }
  }
  return (
    <form className="join-form" onSubmit={submit} noValidate>
      <Text id={labelId} className="join-form-label">
        {t('join.code.label')}
      </Text>
      <PinInput
        ref={first}
        className="join-pin"
        length={JOIN_CODE_LENGTH}
        size="lg"
        gap={6}
        type={typed}
        inputMode="text"
        placeholder=""
        oneTimeCode={false}
        value={value}
        onChange={change}
        // The message says what is wrong; the characters already typed stay as they are.
        // The six boxes are one group named by the sentence above; each box names its place.
        role="group"
        aria-labelledby={labelId}
        getInputProps={(index) => ({
          'aria-label': t('join.code.char', { n: index + 1 }),
          // A sheet's focus trap gives focus to the marked control, not to an autoFocus one.
          ...(autoFocus && index === 0 ? { 'data-autofocus': true } : {}),
          'aria-describedby': message ? `${labelId} ${errorId}` : labelId,
          autoCapitalize: 'characters',
          autoCorrect: 'off',
          spellCheck: false,
          // The library's paste keeps only clean codes; this one also reads `k7m-2qx` and links.
          onPaste: (event) => {
            event.preventDefault()
            const pasted = codeFromInput(event.clipboardData.getData('text/plain'))
            if (!pasted) return
            change(pasted)
            const inputs = event.currentTarget.closest('.join-pin')?.querySelectorAll('input')
            inputs?.[Math.min(pasted.length, JOIN_CODE_LENGTH - 1)]?.focus()
          },
        })}
      />
      {message && (
        <Text id={errorId} role="alert" className="join-form-error">
          {message}
        </Text>
      )}
      <Button type="submit" size="md" fullWidth>
        {t('join.code.submit')}
      </Button>
    </form>
  )
}
