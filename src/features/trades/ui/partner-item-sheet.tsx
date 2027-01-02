import { Group, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { ItemThing, type CatalogueItem } from '@/features/inventory'
import { localizedName } from '@/shared/lib/translations'
import { Modal } from '@/shared/ui/overlays'
import type { TradeItem } from '../domain/trade'
import { lookOf } from './item-details'

/** RYT-109: what the partner puts on the table, read-only: its picture (which opens the shared
 * viewer), name, amount and description. */
export function PartnerItemSheet({
  item,
  details,
  quantity,
  onClose,
}: {
  item: TradeItem
  details?: Map<string, CatalogueItem>
  quantity: number
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const name = localizedName(item, i18n.language)
  return (
    <Modal
      opened
      centered
      onClose={onClose}
      title={<span className="user-copy">{name}</span>}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <Stack gap="md">
        <Group gap="md" wrap="nowrap" align="center">
          <ItemThing item={lookOf(item, details)} size={104} glow viewable={name} />
          <Text size="sm" c="dimmed">
            {t('trade.window.partnerItemAmount', {
              quantity,
              rarity: t(
                item.unidentified ? 'secret.unidentified' : `inventory.rarity.${item.rarity}`,
              ),
            })}
          </Text>
        </Group>
        {item.description && (
          <Text size="sm" className="user-copy preserve-lines">
            {item.description}
          </Text>
        )}
      </Stack>
    </Modal>
  )
}
