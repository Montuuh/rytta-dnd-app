import { NativeSelect } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { useCampaignItemCatalogue } from '../api'
import type { ItemDefinition } from '../domain/item'

/** Whose picture an item has that is not of the rules: an ordinary one of its kind. */
export function LooksSelect({
  campaignId,
  item,
  value,
  onChange,
}: {
  campaignId: string
  item: Pick<ItemDefinition, 'category' | 'slot_kind'>
  value: string | null
  onChange: (looks: string | null) => void
}) {
  const { t, i18n } = useTranslation()
  const packs = useCampaignItemCatalogue(campaignId)
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const kinds = (packs.data?.items ?? []).filter(
    (one) => one.category === item.category && one.slot_kind === item.slot_kind && !one.rarity,
  )
  // What it has already stays, also when it is not one of those.
  const kept = value && !kinds.some((one) => one.key === value)
  if (kinds.length === 0 && !value) return null
  return (
    <NativeSelect
      label={t('secret.face.looks')}
      value={value ?? ''}
      data={[
        { value: '', label: t('secret.face.looksNone') },
        ...(kept ? [{ value, label: t('secret.face.looksKept') }] : []),
        ...kinds
          .map((one) => ({ value: one.key, label: one.name[language] }))
          .sort((a, b) => a.label.localeCompare(b.label, i18n.language)),
      ]}
      onChange={(event) => onChange(event.currentTarget.value || null)}
    />
  )
}
