import { TextInput } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { formatGp } from '@/shared/lib/money'
import { ReasonAudience } from '@/shared/ui/reason-audience'
import type { LootGoldDraft } from '../domain/loot-gold'
import type { LootPerson } from '../domain/loot-lines'
import { GpInput } from './amount-fields'
import { Destinations } from './destinations'
import { ItemThing } from './item-thing'
import { LootLineFrame } from './loot-line'
import './loot-gold.css'

/**
 * The gold beside the things, so one reward hands out both: how much each destination gets, who
 * they are, and, if the DM wants, why (the gold journal keeps it).
 */
export function LootGold({
  campaignId,
  value,
  people,
  disabled,
  onChange,
  onRemove,
}: {
  campaignId: string
  value: LootGoldDraft
  people: readonly LootPerson[]
  disabled?: boolean
  onChange: (next: LootGoldDraft) => void
  onRemove: () => void
}) {
  const { t, i18n } = useTranslation()
  const recipients = value.recipients ?? []
  const amount = t('economy.gp', { value: formatGp(value.amount ?? 0, i18n.language) })
  return (
    <LootLineFrame
      className="loot-gold"
      disabled={disabled}
      picture={
        <ItemThing
          item={{ icon: 'coins', category: 'treasure', basic_key: 'pouch', image_path: null }}
          size={46}
          className="loot-line-picture"
        />
      }
      name={t('gold.loot.title')}
      each={recipients.length > 1 && value.amount ? t('loot.each', { what: amount }) : null}
      amount={
        <GpInput
          aria-label={t('gold.loot.amount')}
          className="loot-gold-amount"
          value={value.amount}
          suffix={` ${t('gold.short')}`}
          onChange={(next) => onChange({ ...value, amount: next })}
        />
      }
      removeLabel={t('gold.loot.remove')}
      onRemove={onRemove}
    >
      <Destinations
        campaignId={campaignId}
        people={people}
        value={recipients}
        label={t('gold.loot.who')}
        onChange={(next) => onChange({ ...value, recipients: next })}
      />
      <TextInput
        label={t('gold.loot.reason')}
        // RYT-254 (Q2): each recipient reads this reason in their news.
        description={
          <ReasonAudience>
            {recipients.length > 0
              ? t('economy.reasonSeen', {
                  count: recipients.length,
                  name: people.find((person) => person.id === recipients[0])?.name ?? '',
                })
              : t('gold.loot.reasonStash')}
          </ReasonAudience>
        }
        inputWrapperOrder={['label', 'input', 'description', 'error']}
        maxLength={200}
        value={value.reason}
        onChange={(event) => onChange({ ...value, reason: event.currentTarget.value })}
      />
    </LootLineFrame>
  )
}
