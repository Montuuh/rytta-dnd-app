import { formatGp } from '@/shared/lib/money'
import { useRef, useState } from 'react'
import { Alert, Button, Checkbox, Group, Loader, Stack, Text } from '@mantine/core'
import { Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { useTranslation } from 'react-i18next'
import { useItemLifecycle } from '../api'
import type { DefinitionImpact } from '../data/repository'
import { newRequestId } from '@/shared/lib/request-id'
import { ShopGlyph } from '@/shared/ui/glyphs/drawings/shop'

/** After a value change, offer to carry the new price to the shops that still sell the item. */
export function PriceSyncDialog({
  campaignId,
  definitionId,
  name,
  price,
  listings,
  onDone,
}: {
  campaignId: string
  definitionId: string
  name: string
  price: number
  listings: DefinitionImpact['listings']
  /** `updated` is the number of repriced listings, or undefined when the DM kept the prices. */
  onDone: (updated?: number) => void
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const { syncPrices } = useItemLifecycle(campaignId)
  const [chosen, setChosen] = useState(() => listings.map((l) => l.id))
  // One key per selection, so a retry after a lost response replays instead of repeating.
  const request = useRef({ ids: '', key: newRequestId() })
  const apply = async () => {
    if (syncPrices.isPending || chosen.length === 0) return
    const ids = [...chosen].sort().join(',')
    if (request.current.ids !== ids) request.current = { ids, key: newRequestId() }
    try {
      const result = await syncPrices.mutateAsync({
        definitionId,
        listingIds: chosen,
        price,
        requestId: request.current.key,
      })
      onDone(result.updated)
    } catch {
      /* The alert below explains and keeps both choices available. */
    }
  }
  return (
    <Modal
      opened
      centered
      fullScreen={phone}
      onClose={() => !syncPrices.isPending && onDone()}
      title={t('lifecycle.syncTitle')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <Stack gap="md">
        <Text className="user-copy">
          {t('lifecycle.syncBody', { name, value: formatGp(price, i18n.language) })}
        </Text>
        <Checkbox.Group
          label={t('lifecycle.syncShops')}
          value={chosen}
          onChange={setChosen}
          className="sync-list"
        >
          <Stack gap={6} mt={6}>
            {listings.map((listing) => (
              <Checkbox.Card
                key={listing.id}
                value={listing.id}
                className="sync-row"
                disabled={syncPrices.isPending}
              >
                <Group wrap="nowrap" gap="sm" align="center">
                  <Checkbox.Indicator />
                  <ShopGlyph size={20} aria-hidden="true" className="sync-row-icon" />
                  <span className="sync-row-body">
                    <span className="sync-row-name user-copy">{listing.shop_name}</span>
                    <span className="sync-row-price">
                      <span>{t('lifecycle.syncCurrent')} </span>
                      <s>{t('store.value', { value: formatGp(listing.price, i18n.language) })}</s>
                      <span aria-hidden="true"> → </span>
                      <strong>{t('store.value', { value: formatGp(price, i18n.language) })}</strong>
                    </span>
                  </span>
                </Group>
              </Checkbox.Card>
            ))}
          </Stack>
        </Checkbox.Group>
        {syncPrices.isError && (
          <Alert color="red" role="alert">
            {syncPrices.error.message === 'cents'
              ? t('inventory.error.cents')
              : t('lifecycle.syncError')}
          </Alert>
        )}
        <Stack gap="xs">
          <Button
            size="md"
            aria-busy={syncPrices.isPending}
            aria-disabled={syncPrices.isPending || chosen.length === 0 || undefined}
            disabled={chosen.length === 0 && !syncPrices.isPending}
            leftSection={syncPrices.isPending ? <Loader size={16} /> : undefined}
            onClick={() => void apply()}
          >
            {t('lifecycle.syncApply', { count: chosen.length })}
          </Button>
          <Button variant="subtle" disabled={syncPrices.isPending} onClick={() => onDone()}>
            {t('lifecycle.syncSkip')}
          </Button>
        </Stack>
      </Stack>
    </Modal>
  )
}
