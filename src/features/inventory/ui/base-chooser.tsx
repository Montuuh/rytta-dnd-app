import { useState } from 'react'
import { Alert, Text, TextInput, UnstyledButton } from '@mantine/core'
import { useQueryClient } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { rankSearch } from '@/shared/lib/search-rank'
import { LoadError } from '@/shared/ui/load-error'
import { Modal } from '@/shared/ui/overlays'
import { catalogueQuery, useCampaignItemCatalogue, useInventoryAction } from '../api'
import type { BasicItem } from '../domain/basic-items'
import { basesOf, composeItem } from '../domain/compose'
import type { ItemDefinition } from '../domain/item'
import { useEffectText } from './effect-text'
import { ItemThing } from './item-thing'
import '@/shared/ui/rows.css'

/** More than these and the list is searched. */
const searchFrom = 10

/**
 * RYT-291 (E5): which weapon or armour a magic one is. What is chosen stays in the storeroom with its dice and
 * its magic together, once: the next time the same one is given again.
 */
export function BaseChooser({
  campaignId,
  definition,
  onChosen,
  onClose,
}: {
  campaignId: string
  definition: ItemDefinition
  onChosen: (item: ItemDefinition) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const userId = state.user!.id
  const cache = useQueryClient()
  const packs = useCampaignItemCatalogue(campaignId)
  const action = useInventoryAction(campaignId)
  const { lines } = useEffectText()
  const [search, setSearch] = useState('')
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const bases = basesOf(definition, packs.data?.items ?? [])
  const shown = search.trim()
    ? rankSearch(bases, search, (item) => [item.name[language], item.name.en, item.name.es])
    : bases
  const armor = bases[0]?.category === 'armor'
  const choose = async (base: BasicItem) => {
    const draft = composeItem(definition, base, language)
    const store = await cache.fetchQuery(catalogueQuery(userId, campaignId))
    const made = store.find(
      (item) =>
        !item.archived && !item.hidden && item.name === draft.name && item.rarity === draft.rarity,
    )
    if (made) return onChosen(made)
    const saved = await action.mutateAsync({
      kind: 'define',
      definitionId: null,
      expectedRevision: null,
      draft,
    })
    if (!('definitionId' in saved)) return
    const after = await cache.fetchQuery({ ...catalogueQuery(userId, campaignId), staleTime: 0 })
    const item = after.find((one) => one.id === saved.definitionId)
    if (item) onChosen(item)
  }
  const says = (item: BasicItem) =>
    [
      item.properties.dice ?? item.properties.flatDamage,
      item.properties.damageType && t(`inventory.damage.${item.properties.damageType}`),
      item.category === 'armor' && t('worn.fx.ac', { value: item.properties.base ?? 10 }),
    ]
      .filter(Boolean)
      .join(' ')
  const magic = lines(definition).join(' · ')
  return (
    <Modal
      opened
      onClose={() => !action.isPending && onClose()}
      title={t(armor ? 'worn.base.armor' : 'worn.base.weapon')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      {magic && (
        <Text size="sm" c="dimmed" mb="sm">
          {magic}
        </Text>
      )}
      {action.isError && (
        <Alert color="red" role="alert" mb="sm">
          {t('inventory.error.unavailable')}
        </Alert>
      )}
      {packs.isPending && <Text role="status">{t('common.loading')}</Text>}
      {packs.isError && !packs.data && (
        <LoadError error={packs.error} onRetry={() => void packs.refetch()} />
      )}
      {bases.length > searchFrom && (
        <TextInput
          mb="sm"
          aria-label={t('worn.base.search')}
          placeholder={t('worn.base.search')}
          leftSection={<Search size={16} aria-hidden="true" />}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
      )}
      {shown.length > 0 && (
        <ul className="rows">
          {shown.map((item) => (
            <li key={item.key} className="rows-line">
              <UnstyledButton
                className="rows-press"
                aria-disabled={action.isPending || undefined}
                onClick={() => !action.isPending && void choose(item).catch(() => undefined)}
              >
                <span className="rows-face">
                  <ItemThing
                    item={{ icon: item.icon, category: item.category, basic_key: item.key }}
                    size={48}
                  />
                </span>
                <span className="rows-words">
                  <span className="rows-name">{item.name[language]}</span>
                  <span className="rows-note">{says(item)}</span>
                </span>
              </UnstyledButton>
            </li>
          ))}
        </ul>
      )}
      {packs.data && shown.length === 0 && (
        <Text c="dimmed">{t(search ? 'inventory.noMatches' : 'worn.base.none')}</Text>
      )}
    </Modal>
  )
}
