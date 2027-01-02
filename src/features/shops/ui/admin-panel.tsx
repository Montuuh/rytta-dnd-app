import { useRef, useState } from 'react'
import { Badge, Button, CloseButton, Group, Loader, Stack, Tabs, Text, Title } from '@mantine/core'
import { Modal } from '@/shared/ui/overlays'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, ChevronDown, EyeOff, Lock, Plus, Trash2, Users } from 'lucide-react'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Link, useSearchParams } from 'react-router'
import { EmptyPage } from '@/shared/ui/empty-page'
import { PageHead } from '@/shared/ui/page-head'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { catalogueQuery, DefinitionEditor, useBaseChoice, useHowSeen } from '@/features/inventory'
import { showsData, StaleLine, useCampaign } from '@/features/campaigns'
import { shopAdminQuery, useShopAction } from '../api'
import {
  ShopError,
  type AdminShop,
  type ShopAction,
  type ShopActionResult,
  type ShopAdmin,
  type ShopDraft,
  draftOf,
} from '../domain/shops'
import { RenameShopDialog } from './editors'
import { ShopThumb } from './shop-image'
import { CreateShopDrawer, StockFromTypeDrawer } from './shop-stocking'
import { ShopKind } from './shop-type-picker'
import type { StockOutcome } from './use-stocking'
import { useGp } from './use-gp'
import { Ledger } from './ledger'
import { PriceModifiers } from './price-modifiers'
import { ShopControls } from './shop-controls'
import { AddItemsDrawer, StockList } from './stock-list'
import { ShopLoad } from './shop-load'
import { newRequestId } from '@/shared/lib/request-id'
import { LoadError } from '@/shared/ui/load-error'
import '@/shared/ui/rows.css'
import './admin.css'

type Dialog =
  | { kind: 'create' }
  | { kind: 'rename'; shop: AdminShop }
  | { kind: 'add'; shop: AdminShop }
  | { kind: 'stock'; shop: AdminShop }
  | { kind: 'editItem'; definitionId: string }
  | { kind: 'archive'; target: 'shop' | 'listing'; id: string; name: string }
  | null

export function ShopAdminPanel({ playersSeeShops }: { playersSeeShops: boolean }) {
  const { t } = useTranslation()
  const gp = useGp()
  const { state } = useAuth()
  const campaign = useCampaign()
  const admin = useQuery(shopAdminQuery(state.user!.id, campaign.id))
  const action = useShopAction(campaign.id)
  const cache = useQueryClient()
  const base = useBaseChoice(campaign.id)
  const secret = useHowSeen(campaign.id, t('catalogue.addToShop'))
  const [params, setParams] = useSearchParams()
  const [dialog, setDialogState] = useState<Dialog>(null)
  const [status, setStatus] = useState<SaveStatus | null>(null)
  const hideTimer = useRef(0)
  // One save pill for every DM change, fixed above the bottom bar so it is always in view.
  const report = (next: SaveStatus | null) => {
    window.clearTimeout(hideTimer.current)
    setStatus(next)
    if (next?.kind === 'saved') hideTimer.current = window.setTimeout(() => setStatus(null), 5000)
  }
  const reportError = (error: unknown) =>
    report({
      kind: 'error',
      text: t(`commerce.error.${error instanceof ShopError ? error.code : 'unavailable'}`),
    })
  const setNotice = (text: string | null) => report(text ? { kind: 'saved', text } : null)
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const listingRequests = useRef(new Map<string, Extract<ShopAction, { kind: 'saveListing' }>>())
  const opener = useRef<HTMLElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const toHeading = useRef(false)
  // Dialogs return focus to the control that opened them, or to the heading when that
  // control is gone (an archived row), so focus never drops to the body.
  const setDialog = (next: Dialog) => {
    if (next?.kind === 'add') {
      setAddError(null)
      listingRequests.current.clear()
    }
    if (next) opener.current = document.activeElement as HTMLElement | null
    setDialogState(next)
    if (!next)
      requestAnimationFrame(() => {
        const target =
          toHeading.current || !opener.current?.isConnected ? heading.current : opener.current
        toHeading.current = false
        target?.focus()
      })
  }
  const tab = params.get('tab') ?? 'shops'
  const setParam = (key: string, value: string) =>
    setParams(
      (prior) => {
        const next = new URLSearchParams(prior)
        next.set(key, value)
        if (key === 'tab') next.delete('ordersFor')
        return next
      },
      { replace: true },
    )
  const perform = (
    next: ShopAction,
    message: string,
    onDone?: (result: ShopActionResult) => void,
  ) => {
    report({ kind: 'saving', text: t('admin.save.saving') })
    action.mutate(next, {
      onSuccess: (result) => {
        setNotice(message)
        if (dialog) setDialog(null)
        onDone?.(result)
      },
      onError: reportError,
    })
  }
  /** Promise-based save for auto-saving controls; reports progress in the pill. */
  const saveAsync = async (next: ShopAction, message: string) => {
    report({ kind: 'saving', text: t('admin.save.saving') })
    try {
      const result = await action.mutateAsync(next)
      setNotice(message)
      return result
    } catch (error) {
      reportError(error)
      throw error
    }
  }
  const key = () => newRequestId()
  const stockedNotice = (outcome: StockOutcome, name: string, created: boolean) => {
    const base = created
      ? outcome.listed > 0
        ? t('admin.notice.shopStocked', { name, count: outcome.listed })
        : t('admin.notice.shopCreated', { name })
      : t('admin.notice.stocked', { name, count: outcome.listed })
    return outcome.unavailable.length > 0
      ? `${base} ${t('admin.notice.stockSkipped', { count: outcome.unavailable.length })}`
      : base
  }
  const data = admin.data
  const saveShop = (shop: AdminShop, draft: ShopDraft, message: string) =>
    perform(
      { kind: 'saveShop', shopId: shop.id, revision: shop.revision, draft, requestId: key() },
      message,
    )

  return (
    <Stack gap="lg" className="shop-admin">
      <PageHead title={t('admin.title')} headingRef={heading} />
      <StaleLine queries={[admin]} />
      <ShopLoad
        pending={admin.isPending}
        failed={!showsData(admin)}
        error={admin.error}
        onRetry={() => void admin.refetch()}
      />
      <SavePill status={status} onClose={() => report(null)} />
      {data && (
        <Tabs
          value={tab}
          onChange={(value) => setParam('tab', value ?? 'shops')}
          keepMounted={false}
        >
          <Tabs.List>
            <Tabs.Tab value="shops">{t('admin.tab.shops')}</Tabs.Tab>
            <Tabs.Tab
              value="ledger"
              rightSection={
                data.pending_orders > 0 ? (
                  <Badge
                    size="sm"
                    variant="light"
                    circle
                    aria-label={t('admin.pendingCount', { count: data.pending_orders })}
                  >
                    {data.pending_orders}
                  </Badge>
                ) : null
              }
            >
              {t('admin.tab.ledger')}
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="shops" pt="md">
            <ShopsTab
              data={data}
              moduleEnabled={playersSeeShops}
              onOrders={(shopId) => setParams({ tab: 'ledger', shop: shopId, ordersFor: shopId })}
              selectedId={params.get('shop')}
              busy={action.isPending || adding}
              onSelect={(id) => setParam('shop', id)}
              onCreate={() => setDialog({ kind: 'create' })}
              onRename={(shop) => setDialog({ kind: 'rename', shop })}
              onArchiveShop={(shop) =>
                setDialog({ kind: 'archive', target: 'shop', id: shop.id, name: shop.name })
              }
              onAddItems={(shop) => setDialog({ kind: 'add', shop })}
              onStockFromType={(shop) => setDialog({ kind: 'stock', shop })}
              onEditItem={(definitionId) => setDialog({ kind: 'editItem', definitionId })}
              saveAsync={saveAsync}
              onAction={perform}
              onRemoveListing={(id, name) =>
                setDialog({ kind: 'archive', target: 'listing', id, name })
              }
            />
          </Tabs.Panel>
          <Tabs.Panel value="ledger" pt="md">
            <Ledger
              initialShop={params.get('ordersFor')}
              data={data}
              busy={action.isPending}
              onAction={(next) =>
                perform(
                  next,
                  t(
                    `admin.notice.order.${next.kind as 'respond' | 'revert' | 'cancel' | 'answer'}`,
                  ),
                  (result) =>
                    result.order &&
                    setNotice(
                      t(`order.notice.${result.order.status}`, { value: gp(result.order.total) }),
                    ),
                )
              }
            />
          </Tabs.Panel>
        </Tabs>
      )}
      {dialog?.kind === 'create' && (
        <CreateShopDrawer
          campaignId={campaign.id}
          onClose={(created) => {
            // A shop whose stocking did not finish still exists: show it.
            if (created) setParam('shop', created)
            setDialog(null)
          }}
          onCreated={(outcome, name) => {
            setParam('shop', outcome.shopId)
            setNotice(stockedNotice(outcome, name, true))
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'stock' && (
        <StockFromTypeDrawer
          campaignId={campaign.id}
          shop={dialog.shop}
          onClose={() => setDialog(null)}
          onStocked={(outcome) => {
            setNotice(stockedNotice(outcome, dialog.shop.name, false))
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'rename' && (
        <RenameShopDialog
          name={dialog.shop.name}
          description={dialog.shop.description}
          busy={action.isPending}
          onClose={() => setDialog(null)}
          onSave={(name, description) =>
            saveShop(
              dialog.shop,
              { ...draftOf(dialog.shop), name, description },
              t('admin.notice.shopSaved', { name }),
            )
          }
        />
      )}
      {dialog?.kind === 'editItem' && (
        <ShopItemEditor
          campaignId={campaign.id}
          definitionId={dialog.definitionId}
          onClose={() => setDialog(null)}
          onSaved={(name) => {
            setDialog(null)
            setNotice(t('catalogue.savedName', { name }))
          }}
        />
      )}
      {base.dialog}
      {secret.dialog}
      {data && dialog?.kind === 'add' && (
        <AddItemsDrawer
          opened
          shop={data.shops.find((shop) => shop.id === dialog.shop.id) ?? dialog.shop}
          error={addError}
          items={data.items.filter((item) => !item.hides)}
          campaignId={campaign.id}
          busy={adding}
          onClose={() => setDialog(null)}
          onAdd={async (picked) => {
            // One idempotent request per item; stop at the first failure and report it.
            setAdding(true)
            setAddError(null)
            setNotice(null)
            try {
              // RYT-291: a magic weapon without a type is sold as the one it is, asked one by one.
              const store = await cache.fetchQuery(catalogueQuery(state.user!.id, campaign.id))
              const items: typeof picked = []
              for (const item of picked) {
                const whole = store.find((one) => one.id === item.id)
                const typed = whole ? await base.resolve(whole) : null
                // RYT-293: and what has a secret, as what it seems.
                const made = typed && (await secret.ask(typed))
                if (!whole || made === whole) items.push(item)
                else if (made)
                  items.push({
                    ...item,
                    id: made.id,
                    name: made.name,
                    // The price of what it is would tell it: without one of its own it enters hidden.
                    value_gp: made.value_gp,
                  })
              }
              // They thought better of all of it: the choice is still there.
              if (items.length === 0) return
              for (const item of items) {
                const requestKey = `${dialog.shop.id}/${item.id}`
                const request =
                  listingRequests.current.get(requestKey) ??
                  ({
                    kind: 'saveListing',
                    shopId: dialog.shop.id,
                    listingId: null,
                    revision: null,
                    draft: {
                      definition_id: item.id,
                      price: item.value_gp ?? 0,
                      stock: null,
                      // Without a DM value the item would sell for 0 gp: it enters hidden.
                      visibility: item.value_gp === null ? 'hidden' : 'shop',
                      access: [],
                    },
                    requestId: key(),
                  } satisfies Extract<ShopAction, { kind: 'saveListing' }>)
                listingRequests.current.set(requestKey, request)
                await action.mutateAsync(request)
              }
              const hidden = items.filter((i) => i.value_gp === null).length
              setNotice(
                hidden > 0
                  ? t('admin.notice.itemsAddedHidden', { count: items.length, hidden })
                  : t('admin.notice.itemsAdded', { count: items.length }),
              )
              setDialog(null)
            } catch (error) {
              setAddError(
                t(`commerce.error.${error instanceof ShopError ? error.code : 'unavailable'}`),
              )
            } finally {
              setAdding(false)
            }
          }}
        />
      )}
      {dialog?.kind === 'archive' && (
        <ConfirmArchive
          name={dialog.name}
          target={dialog.target}
          busy={action.isPending}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            // The archived row leaves; focus the heading instead of a neighbour's button.
            toHeading.current = true
            return dialog.target === 'shop'
              ? perform(
                  { kind: 'archiveShop', shopId: dialog.id },
                  t('admin.notice.shopDeleted', { name: dialog.name }),
                )
              : perform(
                  { kind: 'archiveListing', listingId: dialog.id },
                  t('admin.notice.listingRemoved', { name: dialog.name }),
                )
          }}
        />
      )}
    </Stack>
  )
}

function ShopsTab({
  moduleEnabled,
  onOrders,
  data,
  selectedId,
  busy,
  onSelect,
  onCreate,
  onRename,
  onArchiveShop,
  onAddItems,
  onStockFromType,
  onEditItem,
  saveAsync,
  onAction,
  onRemoveListing,
}: {
  data: ShopAdmin
  moduleEnabled: boolean
  onOrders: (shopId: string) => void
  selectedId: string | null
  busy: boolean
  onSelect: (id: string) => void
  onCreate: () => void
  onRename: (shop: AdminShop) => void
  onArchiveShop: (shop: AdminShop) => void
  onAddItems: (shop: AdminShop) => void
  onStockFromType: (shop: AdminShop) => void
  onEditItem: (definitionId: string) => void
  saveAsync: (action: ShopAction, message: string) => Promise<unknown>
  onAction: (action: ShopAction, message: string, onDone?: () => void) => void
  onRemoveListing: (listingId: string, name: string) => void
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const shop = data.shops.find((s) => s.id === selectedId) ?? data.shops[0] ?? null
  if (!shop)
    return (
      <EmptyPage
        painting="empty-pages/shops"
        title={t('admin.empty.shopsTitle')}
        text={t('admin.empty.shopsHelp')}
      >
        <Button leftSection={<Plus size={16} aria-hidden="true" />} onClick={onCreate}>
          {t('admin.shop.new')}
        </Button>
      </EmptyPage>
    )
  return (
    <div className="admin-shops">
      <nav className="admin-shop-list" aria-label={t('shop.list')}>
        <ul className="rows">
          {data.shops.map((s) => (
            <li key={s.id} className="rows-line">
              <button
                type="button"
                className="rows-press"
                aria-current={s.id === shop.id ? 'true' : undefined}
                onClick={() => {
                  onSelect(s.id)
                  focusWhenReady(() => document.getElementById(`shop-${s.id}`))
                }}
              >
                <ShopThumb path={s.image_path} kind={s.kind} />
                <span className="rows-words">
                  <span className="rows-name user-copy">{s.name}</span>
                  <ShopKind kind={s.kind} />
                  <ShopState shop={s} characters={data.characters} />
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Button
          variant="default"
          leftSection={<Plus size={16} aria-hidden="true" />}
          onClick={onCreate}
        >
          {t('admin.shop.new')}
        </Button>
      </nav>
      <section className="admin-shop-detail" aria-labelledby={`shop-${shop.id}`}>
        <Stack gap="xs">
          <Title order={2} id={`shop-${shop.id}`} tabIndex={-1} className="user-copy">
            {shop.name}
          </Title>
          <Text size="sm" c="dimmed">
            {!moduleEnabled
              ? t('admin.effective.moduleOff')
              : shop.visibility === 'selected' && shop.access.length
                ? t('admin.visibility.onlyFor', {
                    names: data.characters
                      .filter((c) => shop.access.includes(c.id))
                      .map((c) => c.name)
                      .join(', '),
                  })
                : t(
                    shop.visibility === 'party'
                      ? 'admin.effective.party'
                      : 'admin.effective.hidden',
                  )}
          </Text>
          {!moduleEnabled && (
            <Button
              component={Link}
              to={`/campaign/${campaign.id}/members?panel=modules`}
              variant="subtle"
              w="fit-content"
            >
              {t('admin.effective.configure')}
            </Button>
          )}
          {/* RYT-151: stock (shown here) and the shop's orders (in the ledger) read as one segment. */}
          <nav className="ink-segments" aria-label={t('admin.shop.views')}>
            <button
              type="button"
              aria-current="true"
              onClick={() => document.getElementById(`stock-${shop.id}`)?.focus()}
            >
              {t('admin.listing.title')}
            </button>
            <button type="button" onClick={() => onOrders(shop.id)}>
              {t('admin.shop.pending')}
            </button>
          </nav>
        </Stack>
        <details key={shop.id} className="merchant-settings">
          <summary>
            {t('admin.shop.settings')}
            <ChevronDown size={18} aria-hidden="true" className="merchant-settings-go" />
          </summary>
          <ShopControls
            key={shop.id}
            campaignId={campaign.id}
            shop={shop}
            characters={data.characters}
            saveDraft={(draft, revision) =>
              saveAsync(
                {
                  kind: 'saveShop',
                  shopId: shop.id,
                  revision,
                  draft,
                  requestId: newRequestId(),
                },
                t('admin.notice.shopSettings', { name: draft.name }),
              )
            }
            onRename={() => onRename(shop)}
            onArchive={() => onArchiveShop(shop)}
          />
        </details>
        <StockList
          shop={shop}
          data={data}
          busy={busy}
          onAdd={() => onAddItems(shop)}
          onStockFromType={() => onStockFromType(shop)}
          onEditItem={onEditItem}
          onSave={(listing, draft, name, done) =>
            onAction(
              {
                kind: 'saveListing',
                shopId: shop.id,
                listingId: listing.id,
                revision: listing.revision,
                draft,
                requestId: newRequestId(),
              },
              t('admin.notice.listingSaved', { name }),
              done,
            )
          }
          onRemove={(listing, name) => onRemoveListing(listing.id, name)}
        />
        <PriceModifiers
          shop={shop}
          characters={data.characters}
          save={(characterId, name, percent) =>
            saveAsync(
              { kind: 'modifier', shopId: shop.id, characterId, percent },
              t('admin.notice.modifierSaved', { name }),
            )
          }
        />
      </section>
    </div>
  )
}

/** Who sees a shop, and whether it is closed. */
function ShopState({ shop, characters }: { shop: AdminShop; characters: ShopAdmin['characters'] }) {
  const { t } = useTranslation()
  const Icon = shop.visibility === 'hidden' ? EyeOff : shop.visibility === 'selected' ? Users : null
  const names = shop.access
    .map((id) => characters.find((character) => character.id === id)?.name)
    .filter(Boolean)
    .join(', ')
  return (
    <span className="rows-note admin-shop-state">
      {Icon && <Icon size={14} aria-hidden="true" />}
      <span>
        {shop.visibility === 'selected'
          ? t('admin.visibility.onlyFor', { names: names || '—' })
          : t(`admin.visibility.shop.${shop.visibility}`)}
      </span>
      {!shop.is_open && (
        <>
          <Lock size={14} aria-hidden="true" />
          <span>{t('shop.closed')}</span>
        </>
      )}
    </span>
  )
}

/** RYT-027: edit the listed item in place. The editor needs the full definition, so it reads
 * the DM catalogue; changes reach every satchel, shop and the storeroom. */
function ShopItemEditor({
  campaignId,
  definitionId,
  onClose,
  onSaved,
}: {
  campaignId: string
  definitionId: string
  onClose: () => void
  onSaved: (name: string) => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const catalogue = useQuery(catalogueQuery(state.user!.id, campaignId))
  const definition = catalogue.data?.find((item) => item.id === definitionId)
  if (!showsData(catalogue))
    return (
      <Group gap="xs">
        <LoadError look="line" error={catalogue.error} onRetry={() => void catalogue.refetch()} />
        <CloseButton size={44} aria-label={t('common.close')} onClick={onClose} />
      </Group>
    )
  if (!definition) return null
  return (
    <DefinitionEditor
      campaignId={campaignId}
      definition={definition}
      onClose={onClose}
      onSaved={(item) => onSaved(item.name)}
    />
  )
}

function ConfirmArchive({
  name,
  target,
  busy,
  onClose,
  onConfirm,
}: {
  name: string
  target: 'shop' | 'listing'
  busy: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  return (
    <Modal
      opened
      onClose={onClose}
      title={t(target === 'shop' ? 'admin.delete.shopTitle' : 'admin.archive.listingTitle', {
        name,
      })}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <Stack>
        <Text>{t(target === 'shop' ? 'admin.delete.shopHelp' : 'admin.archive.listingHelp')}</Text>
        <Group justify="end">
          <Button variant="subtle" onClick={onClose} data-autofocus>
            {t('common.cancel')}
          </Button>
          <Button
            color="red"
            loading={busy}
            onClick={onConfirm}
            leftSection={target === 'shop' ? <Trash2 size={16} aria-hidden="true" /> : null}
          >
            {t(target === 'shop' ? 'admin.shop.delete' : 'admin.archive.listingConfirm')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

type SaveStatus = { kind: 'saving' | 'saved' | 'error'; text: string }

function SavePill({ status, onClose }: { status: SaveStatus | null; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="save-pill-region" aria-live="polite">
      {status && (
        <div
          className="save-pill"
          data-kind={status.kind}
          role={status.kind === 'error' ? 'alert' : 'status'}
        >
          {status.kind === 'saving' ? (
            <Loader size="xs" aria-hidden="true" />
          ) : status.kind === 'saved' ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <AlertTriangle size={16} aria-hidden="true" />
          )}
          <span>{status.text}</span>
          {status.kind !== 'saving' && (
            <CloseButton size={44} aria-label={t('common.close')} onClick={onClose} />
          )}
        </div>
      )}
    </div>
  )
}
