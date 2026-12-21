import { useEffect, useRef } from 'react'
import { Button, TextInput, UnstyledButton } from '@mantine/core'
import { Coins, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { emptyLootGold, type LootGoldDraft } from '../domain/loot-gold'
import { GpInput } from './amount-fields'
import './loot-gold.css'
import { ReasonAudience } from '@/shared/ui/reason-audience'

/**
 * One gold line beside the item lines, so one reward hands out both. Closed it is a single quiet
 * "Add gold"; open it asks for the amount each recipient gets, who they are, and, if the DM wants,
 * why (the gold journal keeps it).
 */
export function LootGold({
  value,
  characters,
  disabled,
  onChange,
}: {
  value: LootGoldDraft | null
  characters: readonly { id: string; name: string }[]
  disabled?: boolean
  onChange: (next: LootGoldDraft | null) => void
}) {
  const { t } = useTranslation()
  const add = useRef<HTMLButtonElement>(null)
  const line = useRef<HTMLFieldSetElement>(null)
  // The button that was pressed is replaced by the line (and back): focus follows the DM's place.
  const wasOpen = useRef(value !== null)
  const isOpen = value !== null
  useEffect(() => {
    if (isOpen === wasOpen.current) return
    wasOpen.current = isOpen
    const frame = requestAnimationFrame(() =>
      (isOpen ? line.current?.querySelector<HTMLElement>('input') : add.current)?.focus(),
    )
    return () => cancelAnimationFrame(frame)
  }, [isOpen])
  if (!value)
    return (
      <Button
        ref={add}
        variant="default"
        leftSection={<Coins size={18} aria-hidden="true" />}
        disabled={disabled}
        onClick={() => onChange(emptyLootGold(characters.length === 1 ? [characters[0]!.id] : []))}
      >
        {t('gold.loot.add')}
      </Button>
    )
  const all = characters.length > 0 && characters.every((ch) => value.recipients.includes(ch.id))
  return (
    <fieldset className="loot-line loot-gold" ref={line}>
      <legend className="visually-hidden">{t('gold.loot.title')}</legend>
      <div className="loot-line-head">
        <Coins size={24} aria-hidden="true" />
        <span className="loot-line-name" aria-hidden="true">
          {t('gold.loot.title')}
        </span>
        <Button
          variant="subtle"
          color="gray"
          leftSection={<X size={18} aria-hidden="true" />}
          disabled={disabled}
          onClick={() => onChange(null)}
        >
          {t('gold.loot.remove')}
        </Button>
      </div>
      <GpInput
        label={t('gold.loot.each')}
        value={value.amount}
        readOnly={disabled}
        onChange={(amount) => onChange({ ...value, amount })}
      />
      <div className="loot-recipients" role="group" aria-label={t('gold.loot.who')}>
        {characters.length > 1 && (
          <UnstyledButton
            className="loot-recipient loot-all"
            aria-pressed={all}
            onClick={() =>
              onChange({ ...value, recipients: all ? [] : characters.map((ch) => ch.id) })
            }
          >
            {t('loot.all')}
          </UnstyledButton>
        )}
        {characters.map((ch) => (
          <UnstyledButton
            className="loot-recipient"
            key={ch.id}
            aria-pressed={value.recipients.includes(ch.id)}
            onClick={() =>
              onChange({
                ...value,
                recipients: value.recipients.includes(ch.id)
                  ? value.recipients.filter((id) => id !== ch.id)
                  : [...value.recipients, ch.id],
              })
            }
          >
            {ch.name}
          </UnstyledButton>
        ))}
      </div>
      <TextInput
        label={t('gold.loot.reason')}
        // RYT-254 (Q2): each recipient reads this reason in their news.
        description={
          value.recipients.length > 0 ? (
            <ReasonAudience>
              {t('economy.reasonSeen', {
                count: value.recipients.length,
                name: characters.find((ch) => ch.id === value.recipients[0])?.name ?? '',
              })}
            </ReasonAudience>
          ) : undefined
        }
        inputWrapperOrder={['label', 'input', 'description', 'error']}
        maxLength={200}
        value={value.reason}
        readOnly={disabled}
        onChange={(event) => onChange({ ...value, reason: event.currentTarget.value })}
      />
    </fieldset>
  )
}
