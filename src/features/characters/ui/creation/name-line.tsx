import { useEffect, useRef, useState } from 'react'
import { Button, TextInput } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import './starting-kit.css'

/** The name given when the character was added: a line with a way to change it, never asked again
 * (RYT-247, RYT-260). A name that is missing opens the field. */
export function NameLine({ name, onChange }: { name: string; onChange: (name: string) => void }) {
  const { t } = useTranslation()
  const [renaming, setRenaming] = useState(() => !name.trim())
  const asked = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (renaming && asked.current) input.current?.focus()
  }, [renaming])
  if (renaming)
    return (
      <TextInput
        ref={input}
        className="grow-input"
        label={t('creation.name')}
        maxLength={100}
        required
        value={name}
        onChange={(event) => onChange(event.currentTarget.value)}
        error={name.trim() ? undefined : t('creation.nameRequired')}
      />
    )
  return (
    <div className="kit-name">
      <span className="kit-name-label">{t('creation.name')}</span>
      <span className="kit-name-line">
        <span className="kit-name-value user-copy">{name}</span>
        <Button
          variant="subtle"
          aria-label={t('creation.nameChangeNamed')}
          onClick={() => {
            asked.current = true
            setRenaming(true)
          }}
        >
          {t('creation.nameChange')}
        </Button>
      </span>
    </div>
  )
}
