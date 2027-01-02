import { useRef, useState } from 'react'
import { Alert, Button, Loader, NumberInput, Select, Stack, Text } from '@mantine/core'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { GpInput, useBaseChoice, useHowSeen, type ItemDefinition } from '@/features/inventory'
import { shopAdminQuery, useShopAction } from '../api'
import { newRequestId } from '@/shared/lib/request-id'
import { localizedName } from '@/shared/lib/translations'
import { LoadError } from '@/shared/ui/load-error'

export function CatalogueShopPicker({
  campaignId,
  item,
  onClose,
}: {
  campaignId: string
  item: ItemDefinition
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const data = useQuery(shopAdminQuery(state.user!.id, campaignId))
  const action = useShopAction(campaignId)
  // Same placement as the other storeroom drawers: right on wide screens, a bottom sheet on phones.
  const phone = usePhone()
  const [shop, setShop] = useState<string | null>(null)
  const [price, setPrice] = useState<number | null>(item.value_gp ?? 0)
  const [stock, setStock] = useState<number | string>(1)
  const opener = useRef(document.activeElement as HTMLElement | null)
  const dismiss = () => {
    onClose()
    requestAnimationFrame(() => {
      if (opener.current?.isConnected) opener.current.focus()
    })
  }
  const request = useRef(newRequestId())
  const [attempted, setAttempted] = useState(false)
  // RYT-291: a magic weapon without a type is sold as the one it is; a retry sells the same.
  const base = useBaseChoice(campaignId)
  const secret = useHowSeen(campaignId, t('catalogue.addToShop'))
  const [sold, setSold] = useState<ItemDefinition | null>(null)
  const shops = (data.data?.shops ?? []).filter(
    (s) => !s.listings.some((l) => l.definition_id === item.id),
  )
  return (
    <Drawer
      opened
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 420}
      title={t('catalogue.addToShop')}
      returnFocus={false}
      onClose={() => !action.isPending && dismiss()}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      {base.dialog}
      {secret.dialog}
      <Stack>
        <Text fw={600} className="user-copy">
          {localizedName(sold ?? item, i18n.language)}
        </Text>
        {data.isPending && <Text role="status">{t('common.loading')}</Text>}
        {data.isError && (
          <LoadError look="line" error={data.error} onRetry={() => void data.refetch()} />
        )}
        {data.data && shops.length === 0 && <Text>{t('catalogue.noShops')}</Text>}
        <Select
          label={t('catalogue.shop')}
          data={shops.map((s) => ({ value: s.id, label: s.name }))}
          value={shop}
          onChange={setShop}
          disabled={attempted}
        />
        <GpInput
          label={t('catalogue.price')}
          value={price}
          onChange={setPrice}
          disabled={attempted}
        />
        <NumberInput
          label={t('catalogue.stock')}
          min={1}
          max={9999}
          hideControls
          allowDecimal={false}
          value={stock}
          onChange={setStock}
          disabled={attempted}
        />
        <Text size="sm" c="dimmed">
          {t('catalogue.hiddenListing')}
        </Text>
        {action.isError && (
          <Alert role="alert" color="red">
            {t('catalogue.operationError')}
          </Alert>
        )}
        <Button
          aria-disabled={action.isPending || undefined}
          aria-busy={action.isPending}
          leftSection={action.isPending ? <Loader size={16} /> : undefined}
          disabled={!shop || typeof price !== 'number' || typeof stock !== 'number'}
          onClick={async () => {
            if (action.isPending || !shop || typeof price !== 'number' || typeof stock !== 'number')
              return
            const typed = sold ?? (await base.resolve(item))
            const made = sold ?? (typed && (await secret.ask(typed)))
            if (!made) return
            setSold(made)
            setAttempted(true)
            action.mutate(
              {
                kind: 'saveListing',
                shopId: shop,
                listingId: null,
                revision: null,
                draft: { definition_id: made.id, price, stock, visibility: 'hidden', access: [] },
                requestId: request.current,
              },
              { onSuccess: dismiss },
            )
          }}
        >
          {t(attempted ? 'common.retry' : 'catalogue.addToShop')}
        </Button>
      </Stack>
    </Drawer>
  )
}
