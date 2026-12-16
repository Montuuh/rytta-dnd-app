import { Alert, Button, Group, Loader, Stack, Text } from '@mantine/core'
import { PackageMinus } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { removalImpactQuery } from '../api'
import type { ItemDefinition } from '../domain/item'
import { ItemIcon } from './item-icon'
import { useItemText } from './item-text'

/**
 * RYT-228 (P4 A): taking items out asks first and names, per item, the characters that keep theirs
 * and the shops that lose the listing. An open order blocks the whole request, as it does for one.
 */
export function RemovalConfirm({
  opened,
  campaignId,
  items,
  adding,
  onClose,
  onConfirm,
}: {
  /** Kept mounted, so it opens and closes with its transition. */
  opened: boolean
  campaignId: string
  items: ItemDefinition[]
  /** Items brought in by the same Apply. */
  adding: number
  onClose: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const phone = usePhone()
  const text = useItemText()
  const ids = items.map((item) => item.id)
  const impact = useQuery({
    ...removalImpactQuery(state.user!.id, campaignId, ids),
    enabled: opened && ids.length > 0,
  })
  const byId = new Map((impact.data ?? []).map((entry) => [entry.id, entry]))
  const blocked = items.filter((item) => (byId.get(item.id)?.open_orders ?? 0) > 0)
  const consequence = (item: ItemDefinition) => {
    const entry = byId.get(item.id)
    if (!entry) return null
    if (entry.open_orders > 0) return t('pick.confirm.orders')
    const parts = [
      entry.holders.length
        ? t('pick.confirm.holders', {
            count: entry.holders.length,
            names: entry.holders.join(', '),
          })
        : null,
      entry.shops.length
        ? t('pick.confirm.shops', { count: entry.shops.length, names: entry.shops.join(', ') })
        : null,
    ].filter(Boolean)
    return parts.length ? parts.join('. ') : t('pick.confirm.nobody')
  }
  return (
    <Modal
      opened={opened}
      // The list moves focus itself: back to Apply, or to the bar once the removal ran.
      returnFocus={false}
      className="pick-confirm-modal"
      onClose={onClose}
      fullScreen={phone}
      size="lg"
      title={t('pick.confirm.title', { count: items.length })}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <Stack gap="md">
        {impact.isPending && (
          <Group gap="xs" role="status">
            <Loader size={16} />
            <Text size="sm">{t('common.loading')}</Text>
          </Group>
        )}
        {impact.isError && (
          <Alert color="red" role="alert">
            {t('query.error')}{' '}
            <Button variant="subtle" onClick={() => void impact.refetch()}>
              {t('common.retry')}
            </Button>
          </Alert>
        )}
        <ul className="pick-confirm-list">
          {items.map((item) => {
            const line = consequence(item)
            const open = (byId.get(item.id)?.open_orders ?? 0) > 0
            return (
              <li key={item.id} className="pick-confirm-row" data-blocked={open || undefined}>
                <ItemIcon
                  icon={item.icon}
                  imagePath={item.image_path}
                  category={item.category}
                  basicKey={item.basic_key}
                  size={40}
                  frame={`store-glyph rarity-${item.rarity}`}
                />
                <span className="pick-confirm-body">
                  <span className="pick-row-name user-copy">{text.nameOf(item)}</span>
                  {line && <span className="pick-confirm-line user-copy">{line}</span>}
                </span>
              </li>
            )
          })}
        </ul>
        {blocked.length > 0 ? (
          <Alert color="yellow" role="alert">
            {t('pick.confirm.blocked', { count: blocked.length })}
          </Alert>
        ) : (
          <Text size="sm">{t('pick.confirm.back')}</Text>
        )}
        <Stack gap="xs">
          <Button
            className="danger-solid"
            size="md"
            disabled={!impact.data || blocked.length > 0}
            leftSection={<PackageMinus size={18} aria-hidden="true" />}
            onClick={onConfirm}
          >
            {adding
              ? t('pick.confirm.submitBoth', { count: items.length, adding })
              : t('pick.confirm.submit', { count: items.length })}
          </Button>
          <Button variant="subtle" onClick={onClose} data-autofocus>
            {t('common.cancel')}
          </Button>
        </Stack>
      </Stack>
    </Modal>
  )
}
