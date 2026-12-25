import { useState } from 'react'
import { Chip, Group, SegmentedControl, Stack } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { showsData, StaleLine, useCampaign } from '@/features/campaigns'
import { RefreshControl } from '@/shared/ui/refresh-control'
import { liveOrders, ordersQuery } from '../api'
import { isOpenOrder, type ShopAction, type ShopAdmin } from '../domain/shops'
import { OrderCard } from './orders'
import { EmptyNote } from './visuals'
import { ShopLoad } from './shop-load'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'
import { tabRow } from '@/shared/ui/tab-row'

type View = 'needs' | 'awaiting' | 'history'

/**
 * The DM's order book: what needs an answer, what waits on a Player, and the history with
 * revert. Views are a segmented control with live counts; people and shops are chips.
 */
export function Ledger({
  initialShop,
  data,
  busy,
  onAction,
}: {
  initialShop: string | null
  data: ShopAdmin
  busy: boolean
  onAction: (action: ShopAction) => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const campaign = useCampaign()
  const orders = useQuery({ ...ordersQuery(state.user!.id, campaign.id, null), ...liveOrders })
  // Only a refresh the DM asked for spins the icon; the 5 s background polls stay still.
  const [refreshing, setRefreshing] = useState(false)
  const refresh = () => {
    setRefreshing(true)
    void orders.refetch().finally(() => setRefreshing(false))
  }
  const [character, setCharacter] = useState('all')
  const [shop, setShop] = useState(initialShop ?? 'all')
  const filtered = (orders.data ?? []).filter(
    (o) =>
      (character === 'all' || o.character.id === character) &&
      (shop === 'all' || o.shop.id === shop),
  )
  const groups = {
    needs: filtered.filter((o) => o.status === 'pending'),
    awaiting: filtered.filter((o) => o.status === 'countered'),
    history: filtered.filter((o) => !isOpenOrder(o)),
  }
  const [chosen, setChosen] = useState<View | null>(initialShop ? 'needs' : null)
  // Orders the DM just acted on stay in the current view (showing their new status) until
  // the view changes, so the card and the focus inside it never vanish mid-task.
  const [kept, setKept] = useState<string[]>([])
  const setView = (next: View) => {
    setKept([])
    setChosen(next)
  }
  // Open on what needs the DM; fall back to history when nothing waits.
  const view: View =
    chosen ??
    (groups.needs.length > 0 ? 'needs' : groups.awaiting.length > 0 ? 'awaiting' : 'history')
  const list = filtered.filter((o) => groups[view].includes(o) || kept.includes(o.id))
  const shopsWithOrders = data.shops.filter(
    (s) => s.id === initialShop || (orders.data ?? []).some((o) => o.shop.id === s.id),
  )
  return (
    <Stack gap="md">
      <div className="ledger-toolbar">
        <RefreshControl
          onRefresh={refresh}
          fetching={refreshing}
          updatedAt={orders.dataUpdatedAt}
          label={t('admin.ledger.refresh')}
        />
      </div>
      <SegmentedControl
        fullWidth
        value={view}
        onChange={(next) => setView(next as View)}
        aria-label={t('admin.ledger.view')}
        data={(['needs', 'awaiting', 'history'] as const).map((v) => ({
          value: v,
          label: t(`admin.ledger.views.${v}`, { count: groups[v].length }),
        }))}
        className="wrap-segments order-views"
      />
      {data.characters.length > 1 && (
        <Chip.Group value={character} onChange={(v) => setCharacter(v as string)}>
          <Group
            gap="xs"
            ref={tabRow}
            className="key-strip"
            role="group"
            aria-label={t('admin.ledger.character')}
          >
            <Chip value="all">{t('admin.ledger.everyone')}</Chip>
            {data.characters.map((c) => (
              <Chip key={c.id} value={c.id}>
                <span className="user-copy">{c.name}</span>
              </Chip>
            ))}
          </Group>
        </Chip.Group>
      )}
      {(initialShop || shopsWithOrders.length > 1) && (
        <Chip.Group value={shop} onChange={(v) => setShop(v as string)}>
          <Group
            gap="xs"
            ref={tabRow}
            className="key-strip"
            role="group"
            aria-label={t('admin.ledger.shop')}
          >
            <Chip value="all">{t('admin.ledger.allShops')}</Chip>
            {shopsWithOrders.map((s) => (
              <Chip key={s.id} value={s.id}>
                <span className="user-copy">{s.name}</span>
              </Chip>
            ))}
          </Group>
        </Chip.Group>
      )}
      <StaleLine queries={[orders]} />
      <ShopLoad
        pending={orders.isPending}
        failed={!showsData(orders)}
        error={orders.error}
        onRetry={() => void orders.refetch()}
      />
      {orders.data && list.length === 0 && (
        <EmptyNote icon={ScrollGlyph}>{t(`admin.ledger.empty.${view}`)}</EmptyNote>
      )}
      <div className="order-grid" aria-live="polite">
        {list.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            itemOf={(id) => data.items.find((item) => item.id === id)}
            role="dm"
            busy={busy}
            onAction={(next) => {
              if ('orderId' in next) setKept((prior) => [...prior, next.orderId])
              onAction(next)
            }}
          />
        ))}
      </div>
    </Stack>
  )
}
