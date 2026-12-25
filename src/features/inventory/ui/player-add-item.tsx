import { useRef, useState } from 'react'
import { Alert, Button, Loader, Stack, Text, TextInput } from '@mantine/core'
import { Drawer } from '@/shared/ui/overlays'
import { useDebouncedValue } from '@mantine/hooks'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { newRequestId } from '@/shared/lib/request-id'
import { localizedDescription, localizedName } from '@/shared/lib/translations'
import { AnvilGlyph } from '@/shared/ui/glyphs/drawings/anvil'
import { usePhone } from '@/shared/ui/use-viewport'
import {
  catalogueSearchQuery,
  takeablePackItemsQuery,
  useInventoryAction,
  useTakePackItem,
} from '../api'
import type { TakeableItem } from '../data/repository'
import { itemCategories, type ItemCategory } from '../domain/item'
import { PickList } from './pick-list'
import { Stepper } from './stepper'
import { useWeightFormat } from './use-weight'
import '@/shared/ui/pick-dock.css'
import './pick-list.css'

const isCategory = (value: string): value is ItemCategory =>
  (itemCategories as readonly string[]).includes(value)

/**
 * RYT-105 Player "Add item": search the basic items of the campaign first and add one with an
 * amount; when nothing fits, propose a new item for the DM to review. RYT-222: with the DM's
 * switch on, the common items of the campaign's packs are offered too and join the storeroom
 * when taken.
 */
export function PlayerAddItem({
  campaignId,
  character,
  onClose,
  onDone,
  onPropose,
}: {
  campaignId: string
  character: { id: string; name: string }
  onClose: () => void
  onDone: (message: string) => void
  /** Opens the proposal forge, seeded with what the Player searched for. */
  onPropose: (name: string) => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const { format } = useWeightFormat()
  const phone = usePhone()
  const [search, setSearch] = useState('')
  const [debounced] = useDebouncedValue(search, 250)
  const query = useQuery({
    ...catalogueSearchQuery(state.user!.id, campaignId, debounced, 60),
  })
  const packs = useQuery(takeablePackItemsQuery(state.user!.id, campaignId, debounced))
  const action = useInventoryAction(campaignId)
  const take = useTakePackItem(campaignId)
  const busy = action.isPending || take.isPending
  const [picked, setPicked] = useState<string | null>(null)
  const [amount, setAmount] = useState<number | null>(1)
  const [failed, setFailed] = useState(false)
  const requests = useRef(new Map<string, string>())
  // Players may add only basic catalogue items to themselves; new items go through the DM.
  const items = (query.data ?? [])
    .filter((item) => item.basic_key)
    .sort((a, b) =>
      localizedName(a, i18n.language).localeCompare(localizedName(b, i18n.language), i18n.language),
    )
  const packName = (entry: TakeableItem) =>
    (i18n.language.startsWith('en') ? entry.name_en : entry.name_es) ||
    entry.name_es ||
    entry.name_en
  const packId = (entry: TakeableItem) => `pack:${entry.pack_id}:${entry.key}`
  // Pack items the storeroom already holds are listed by the server as storeroom items instead.
  const packItems = packs.data?.enabled ? packs.data.items : []
  const item = items.find((entry) => entry.id === picked) ?? null
  const packItem = item ? null : (packItems.find((entry) => packId(entry) === picked) ?? null)
  const give = async () => {
    if ((!item && !packItem) || busy) return
    const quantity = amount ?? 1
    const key = `${picked}:${quantity}`
    if (!requests.current.has(key)) requests.current.set(key, newRequestId())
    setFailed(false)
    try {
      if (item)
        await action.mutateAsync({
          kind: 'grant',
          characterId: character.id,
          definitionId: item.id,
          amount: quantity,
          requestId: requests.current.get(key),
        })
      else
        await take.mutateAsync({
          characterId: character.id,
          item: packItem!,
          amount: quantity,
          requestId: requests.current.get(key)!,
        })
      onDone(
        t('addItem.taken', {
          item: item ? localizedName(item, i18n.language) : packName(packItem!),
          amount: quantity,
        }),
      )
    } catch {
      setFailed(true)
    }
  }
  const propose = (
    <Button
      variant="subtle"
      className="propose-link"
      leftSection={<AnvilGlyph size={18} aria-hidden="true" />}
      disabled={busy}
      onClick={() => onPropose(search.trim())}
    >
      {t('items.propose.open')}
    </Button>
  )
  // Nothing to pick: proposing is the only way forward, so it is the action of the drawer.
  const nothingToPick =
    Boolean(query.data) && !packs.isPending && items.length === 0 && packItems.length === 0
  const anything = items.length + packItems.length > 0
  const pick = (id: string) => {
    setPicked(id)
    setFailed(false)
  }
  const picking = Boolean(item || packItem)
  const description = item ? localizedDescription(item, i18n.language) : ''
  return (
    <Drawer
      opened
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? '92%' : 480}
      title={t('addItem.title', { name: character.name })}
      onClose={() => !busy && onClose()}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      className="add-item-drawer"
    >
      <Stack gap="md">
        <TextInput
          label={t('items.add.search')}
          placeholder={t('items.add.placeholder')}
          leftSection={<Search size={16} aria-hidden="true" />}
          rightSection={query.isFetching ? <Loader size={16} /> : undefined}
          value={search}
          onChange={(event) => {
            setSearch(event.currentTarget.value)
            setFailed(false)
          }}
          data-autofocus
        />
        {query.isPending && <Text role="status">{t('common.loading')}</Text>}
        {query.isError && (
          <Alert color="red" role="alert">
            {query.error.message === 'forbidden' ? t('items.add.forbidden') : t('query.error')}{' '}
            <Button variant="subtle" onClick={() => void query.refetch()}>
              {t('common.retry')}
            </Button>
          </Alert>
        )}
        {nothingToPick && (
          <Stack gap="sm">
            <Text>
              {debounced.trim()
                ? t('items.add.noMatch', { query: debounced.trim() })
                : t('items.add.noneYet')}
            </Text>
            <Button
              size="lg"
              fullWidth
              leftSection={<AnvilGlyph size={20} aria-hidden="true" />}
              disabled={busy}
              onClick={() => onPropose(search.trim())}
            >
              {t('items.propose.openEmpty')}
            </Button>
          </Stack>
        )}
        {anything && items.length > 0 && (
          <PickList
            label={t('addItem.pickGroup')}
            selected={picked}
            disabled={busy}
            onPick={pick}
            entries={items.map((entry) => ({
              id: entry.id,
              name: localizedName(entry, i18n.language),
              meta: [
                t(`inventory.category.${entry.category}`),
                entry.weight_lb > 0 ? format(entry.weight_lb) : null,
              ],
              item: entry,
            }))}
          />
        )}
        {/* RYT-222: what the packs offer is its own group, under its own heading. */}
        {anything && packItems.length > 0 && (
          <Stack gap={6}>
            <Text size="sm" fw={600}>
              {t('items.take.fromPack')}
            </Text>
            <PickList
              label={t('items.take.fromPack')}
              selected={picked}
              disabled={busy}
              onPick={pick}
              entries={packItems.map((entry) => ({
                id: packId(entry),
                name: packName(entry),
                meta: [
                  entry.category && isCategory(entry.category)
                    ? t(`inventory.category.${entry.category}`)
                    : null,
                  entry.weight_lb ? format(entry.weight_lb) : null,
                ],
                item: {
                  icon: entry.icon ?? 'package',
                  category: entry.category && isCategory(entry.category) ? entry.category : 'gear',
                  basic_key: entry.key,
                  image_path: null,
                  rarity: 'common' as const,
                },
              }))}
            />
          </Stack>
        )}
        {anything && propose}
        {!nothingToPick && (
          <div className="pick-dock">
            {item && description && (
              <Text size="sm" className="pick-description user-copy preserve-lines">
                {description}
              </Text>
            )}
            {/* J3-13: what a self-added container will not do is said before it is added. */}
            {item?.properties.container?.loadReductionPercent ? (
              <Text size="sm" className="pick-caveat" role="note">
                {t('addItem.containerCaveat')}
              </Text>
            ) : null}
            {picking && (
              <Stepper
                label={t('inventory.card.amount')}
                min={1}
                max={1000}
                required
                longPress
                value={amount}
                onChange={setAmount}
                disabled={busy}
              />
            )}
            {failed && (
              <Alert color="red" role="alert" my="xs">
                {t('addItem.takeError')}
              </Alert>
            )}
            <Button
              size="lg"
              fullWidth
              mt="xs"
              aria-busy={busy}
              aria-disabled={busy || !picking || undefined}
              disabled={!picking && !busy}
              leftSection={busy ? <Loader size={16} /> : undefined}
              onClick={() => void give()}
            >
              {picking
                ? failed
                  ? t('common.retry')
                  : t('addItem.take', { amount: amount ?? 1 })
                : t('addItem.pickFirst')}
            </Button>
          </div>
        )}
      </Stack>
    </Drawer>
  )
}
