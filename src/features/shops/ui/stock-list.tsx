import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  ActionIcon,
  Badge,
  Button,
  Loader,
  Collapse,
  Group,
  NumberInput,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Title,
  UnstyledButton,
  Drawer,
} from '@mantine/core'
import { signed } from '@/shared/lib/signed'
import { useBackToClose } from '@/shared/ui/use-back-to-close'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import { listingMarkId, useTreasury } from '@/shared/ui/treasury-context'
import { usePhone } from '@/shared/ui/use-viewport'
import {
  Check,
  ChevronDown,
  EyeOff,
  Hammer,
  Minus,
  Pencil,
  Plus,
  PackageOpen,
  PackagePlus,
  Search,
  Trash2,
  Users,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLongPress } from '@/shared/ui/use-long-press'
import {
  DefinitionEditor,
  EmptyPanel,
  GpInput,
  itemCategories,
  useItemPicture,
  type ItemCategory,
} from '@/features/inventory'
import {
  matchesName,
  modifiedPrice,
  type AdminItem,
  type AdminListing,
  type AdminShop,
  type ListingDraft,
  type ListingVisibility,
  type ShopAdmin,
} from '../domain/shops'
import { roundGp } from '@/shared/lib/money'
import { localizedName } from '@/shared/lib/translations'
import { AccessChips } from './shop-controls'
import { useGp } from './use-gp'
import { EmptyNote, GoldAmount, ItemGlyph } from './visuals'
import './pictures.css'
import './shops.css'

/** − / + with a hold for ×10, the same stepper feel as Party resources (ADR 015). */
function Stepper({
  label,
  value,
  min,
  max,
  suffix,
  money = false,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  suffix?: string
  /** Gold to the copper: the field takes two decimals, the steps stay whole gold. */
  money?: boolean
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  const clamp = (next: number) => roundGp(Math.max(min, Math.min(max, next)))
  const down = useLongPress(
    () => onChange(clamp(value - 1)),
    () => onChange(clamp(value - 10)),
  )
  const up = useLongPress(
    () => onChange(clamp(value + 1)),
    () => onChange(clamp(value + 10)),
  )
  return (
    <div className="stock-stepper">
      <Text size="sm" fw={500} mb={4}>
        {label}
      </Text>
      <Group gap={6} wrap="nowrap">
        <ActionIcon
          variant="light"
          size={44}
          aria-label={t('admin.stepper.down', { label })}
          disabled={value <= min}
          {...down}
        >
          <Minus size={18} />
        </ActionIcon>
        {money ? (
          <GpInput
            aria-label={label}
            max={max}
            value={value}
            suffix={suffix}
            onChange={(next) => onChange(clamp(next ?? 0))}
            w={120}
            classNames={{ input: 'stepper-input' }}
          />
        ) : (
          <NumberInput
            hideControls
            aria-label={label}
            min={min}
            max={max}
            allowDecimal={false}
            value={value}
            suffix={suffix}
            onChange={(next) => onChange(clamp(Number(next) || 0))}
            w={110}
            classNames={{ input: 'stepper-input' }}
          />
        )}
        <ActionIcon
          variant="light"
          size={44}
          aria-label={t('admin.stepper.up', { label })}
          disabled={value >= max}
          {...up}
        >
          <Plus size={18} />
        </ActionIcon>
      </Group>
      <Text size="xs" c="dimmed" mt={4}>
        {t('admin.stepper.hint')}
      </Text>
    </div>
  )
}

function ListingRow({
  shop,
  listing,
  item,
  characters,
  expanded,
  busy,
  onToggle,
  onSave,
  onRemove,
  onEditItem,
}: {
  shop: AdminShop
  listing: AdminListing
  item: AdminItem
  characters: ShopAdmin['characters']
  expanded: boolean
  busy: boolean
  onToggle: () => void
  onSave: (draft: ListingDraft) => void
  onRemove: () => void
  onEditItem?: () => void
}) {
  const { t, i18n } = useTranslation()
  const gp = useGp()
  // RYT-209: the DM's Treasury words a price a finding touches, and the fix that clears it.
  const treasury = useTreasury()
  const ListingMark = treasury?.ListingMark
  const ListingFix = treasury?.ListingFix
  const name = localizedName(item, i18n.language)
  const initial: ListingDraft = {
    definition_id: listing.definition_id,
    price: listing.price,
    stock: listing.stock,
    visibility: listing.visibility,
    access: listing.access,
  }
  const [draft, setDraft] = useState(initial)
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  // RYT-209: when the server row moves (a fix, another DM), a clean draft follows it; a draft
  // with edits of its own keeps them and says the row changed, so a save never writes over it.
  const serverKey = JSON.stringify(initial)
  const [seen, setSeen] = useState(serverKey)
  const [moved, setMoved] = useState(false)
  if (seen !== serverKey) {
    setSeen(serverKey)
    if (JSON.stringify(draft) === seen) {
      setDraft(initial)
      setMoved(false)
    } else setMoved(true)
  }
  const panelId = `listing-panel-${listing.id}`
  const pictured = useItemPicture(item.image_path)
  const names = listing.access
    .map((id) => characters.find((c) => c.id === id)?.name)
    .filter(Boolean)
    .join(', ')
  return (
    <li className={`stock-row ${expanded ? 'is-expanded' : ''}`}>
      {/* RYT-098: a picture is its own button beside the one that opens the editor. */}
      <div className={pictured ? 'stock-row-lead is-pictured' : 'stock-row-lead'}>
        {pictured && (
          <ItemGlyph
            imagePath={item.image_path}
            icon={item.icon}
            rarity={item.rarity}
            viewable
            name={name}
          />
        )}
        <UnstyledButton
          id={`listing-main-${listing.id}`}
          className="stock-row-main"
          aria-expanded={expanded}
          aria-controls={panelId}
          aria-describedby={ListingMark && !expanded ? listingMarkId(listing.id) : undefined}
          onClick={() => {
            // Unsaved edits survive collapsing (the row says so); a clean editor reopens
            // from the server row so it never shows stale values.
            if (!expanded && !dirty) setDraft(initial)
            onToggle()
          }}
        >
          {!pictured && (
            <ItemGlyph imagePath={item.image_path} icon={item.icon} rarity={item.rarity} />
          )}
          <span className="stock-row-body">
            <span className="stock-row-name user-copy">{name}</span>
            <span className="stock-row-meta">
              {listing.stock === null
                ? t('shop.stockUnlimited')
                : listing.stock === 0
                  ? t('shop.soldOut')
                  : t('admin.listing.stockCount', { count: listing.stock })}
            </span>
            {/* The open editor carries the note with its fix: one statement of the mark, not two. */}
            {ListingMark && !expanded && <ListingMark listingId={listing.id} />}
            {dirty && !expanded && (
              <Badge variant="filled" size="sm" className="unsaved-badge">
                {t('admin.listing.unsaved')}
              </Badge>
            )}
            {listing.visibility !== 'shop' && (
              <Badge
                variant="outline"
                size="sm"
                leftSection={
                  listing.visibility === 'hidden' ? (
                    <EyeOff size={12} aria-hidden="true" />
                  ) : (
                    <Users size={12} aria-hidden="true" />
                  )
                }
              >
                {listing.visibility === 'hidden'
                  ? t('admin.visibility.listing.hidden')
                  : t('admin.visibility.onlyFor', { names: names || '—' })}
              </Badge>
            )}
          </span>
          <GoldAmount value={listing.price} size="sm" />
          <ChevronDown size={18} aria-hidden="true" className="stock-row-chevron" />
        </UnstyledButton>
      </div>
      <Collapse expanded={expanded} id={panelId}>
        {expanded && (
          <Stack gap="md" className="stock-row-editor">
            {moved && dirty && (
              <Alert color="yellow" role="status">
                <Group justify="space-between" gap="sm" wrap="wrap">
                  <Text size="sm">{t('admin.listing.moved')}</Text>
                  <Button
                    variant="default"
                    onClick={() => {
                      setDraft(initial)
                      setMoved(false)
                      // The button leaves with the notice: focus goes to the Price field it reset.
                      requestAnimationFrame(() =>
                        document.querySelector<HTMLElement>(`#${panelId} input`)?.focus(),
                      )
                    }}
                  >
                    {t('admin.listing.useCurrent')}
                  </Button>
                </Group>
              </Alert>
            )}
            {ListingFix && (
              <ListingFix
                listingId={listing.id}
                onFixed={() => document.getElementById(`listing-main-${listing.id}`)?.focus()}
              />
            )}
            {onEditItem && (
              <div className="stock-item-link">
                <Button
                  variant="light"
                  leftSection={<Pencil size={16} aria-hidden="true" />}
                  onClick={onEditItem}
                  aria-label={`${t('shop.editItem')}: ${name}`}
                >
                  {t('shop.editItem')}
                </Button>
                <Text size="sm" c="dimmed">
                  {t('shop.editItemHint')}
                </Text>
              </div>
            )}
            <Group align="start" gap="xl" wrap="wrap">
              <Stepper
                label={t('shop.price')}
                value={draft.price}
                min={0}
                max={100_000_000}
                suffix={` ${t('gold.short')}`}
                money
                onChange={(price) => setDraft({ ...draft, price })}
              />
              <div className="price-quick">
                <Text size="sm" fw={500} mb={4}>
                  {t('admin.listing.quickPrice')}
                </Text>
                <Group gap={6}>
                  {item.value_gp !== null && (
                    <Button
                      variant="default"
                      onClick={() => setDraft({ ...draft, price: item.value_gp ?? 0 })}
                    >
                      {t('admin.listing.useValue', { value: gp(item.value_gp) })}
                    </Button>
                  )}
                  {[-10, 10, 25].map((pct) => (
                    <Button
                      key={pct}
                      variant="default"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          price: modifiedPrice(draft.price, pct),
                        })
                      }
                    >
                      {`${signed(pct)}%`}
                    </Button>
                  ))}
                </Group>
              </div>
            </Group>
            <div>
              <Text size="sm" fw={500} mb={6} id={`stock-mode-${listing.id}`}>
                {t('admin.listing.stockMode')}
              </Text>
              <SegmentedControl
                aria-labelledby={`stock-mode-${listing.id}`}
                value={draft.stock === null ? 'unlimited' : 'limited'}
                onChange={(mode) =>
                  setDraft({ ...draft, stock: mode === 'unlimited' ? null : (listing.stock ?? 1) })
                }
                data={[
                  { value: 'unlimited', label: t('admin.listing.unlimited') },
                  { value: 'limited', label: t('admin.listing.limited') },
                ]}
              />
              {draft.stock !== null && (
                <div className="controls-indent">
                  <Stepper
                    label={t('admin.listing.stock')}
                    value={draft.stock}
                    min={0}
                    max={9999}
                    onChange={(stock) => setDraft({ ...draft, stock })}
                  />
                </div>
              )}
            </div>
            <div>
              <Text size="sm" fw={500} mb={6} id={`listing-vis-${listing.id}`}>
                {t('admin.listing.visibility')}
              </Text>
              <SegmentedControl
                fullWidth
                aria-labelledby={`listing-vis-${listing.id}`}
                value={draft.visibility}
                onChange={(visibility) =>
                  setDraft({ ...draft, visibility: visibility as ListingVisibility })
                }
                data={(['shop', 'hidden', 'selected'] as const).map((v) => ({
                  value: v,
                  label: t(`admin.visibility.listing.${v}`),
                }))}
                className="wrap-segments"
              />
              {draft.visibility === 'selected' && (
                <div className="controls-indent">
                  <AccessChips
                    label={t('admin.listing.access')}
                    characters={characters}
                    value={draft.access}
                    onChange={(access) => setDraft({ ...draft, access })}
                  />
                </div>
              )}
              {shop.visibility === 'hidden' && draft.visibility !== 'hidden' && (
                <Text size="xs" c="dimmed" mt={4}>
                  {t('admin.listing.shopHidden')}
                </Text>
              )}
            </div>
            <Group justify="space-between">
              <Button
                variant="subtle"
                color="red"
                leftSection={<Trash2 size={16} aria-hidden="true" />}
                onClick={onRemove}
              >
                {t('admin.archive.listingConfirm')}
              </Button>
              <Group gap="xs">
                <Button variant="subtle" disabled={!dirty} onClick={() => setDraft(initial)}>
                  {t('admin.listing.discard')}
                </Button>
                <Button
                  loading={busy}
                  disabled={
                    !dirty || (draft.visibility === 'selected' && draft.access.length === 0)
                  }
                  onClick={() => onSave(draft)}
                >
                  {t('admin.listing.saveChanges')}
                </Button>
              </Group>
            </Group>
          </Stack>
        )}
      </Collapse>
    </li>
  )
}

export function StockList({
  shop,
  data,
  busy,
  onAdd,
  onStockFromType,
  onSave,
  onRemove,
  onEditItem,
}: {
  shop: AdminShop
  data: ShopAdmin
  busy: boolean
  onAdd: () => void
  /** RYT-107: fill an empty shop from a shop type. */
  onStockFromType: () => void
  onEditItem?: (definitionId: string) => void
  onSave: (listing: AdminListing, draft: ListingDraft, name: string, done: () => void) => void
  onRemove: (listing: AdminListing, name: string) => void
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState<string | null>(null)
  const empty = shop.listings.length === 0
  return (
    <section aria-labelledby={`stock-${shop.id}`}>
      <Group justify="space-between" mt="lg" mb="sm">
        <Title order={3} tabIndex={-1} id={`stock-${shop.id}`}>
          {t('admin.listing.title')}
        </Title>
        <Button
          variant={empty ? 'light' : 'filled'}
          leftSection={<Plus size={16} aria-hidden="true" />}
          onClick={onAdd}
        >
          {t('admin.listing.new')}
        </Button>
      </Group>
      {empty ? (
        <EmptyPanel
          art="shop"
          title={t('admin.type.emptyTitle')}
          action={
            <Button
              leftSection={<PackagePlus size={16} aria-hidden="true" />}
              onClick={onStockFromType}
            >
              {t('admin.type.stockFrom')}
            </Button>
          }
        >
          {t('admin.type.emptyShelves')}
        </EmptyPanel>
      ) : (
        <ul className="stock-list">
          {shop.listings.map((listing) => {
            const item = data.items.find((i) => i.id === listing.definition_id)
            if (!item) return null
            const name = localizedName(item, i18n.language)
            return (
              <ListingRow
                key={listing.id}
                shop={shop}
                listing={listing}
                item={item}
                characters={data.characters}
                expanded={open === listing.id}
                busy={busy}
                onToggle={() => setOpen(open === listing.id ? null : listing.id)}
                onSave={(draft) =>
                  onSave(listing, draft, name, () => {
                    setOpen(null)
                    requestAnimationFrame(() =>
                      document.getElementById(`listing-main-${listing.id}`)?.focus(),
                    )
                  })
                }
                onRemove={() => onRemove(listing, name)}
                onEditItem={onEditItem ? () => onEditItem(listing.definition_id) : undefined}
              />
            )
          })}
        </ul>
      )}
    </section>
  )
}

/**
 * Pick several catalog items at once from an icon grid; each lands at its DM value. RYT-107: the
 * header carries the search and New item, so creating an item never needs a scroll; a search
 * without results offers to create it.
 */
export function AddItemsDrawer({
  opened,
  shop,
  items,
  campaignId,
  error,
  busy,
  onClose,
  onAdd,
}: {
  opened: boolean
  shop: AdminShop
  items: AdminItem[]
  campaignId: string
  error: string | null
  busy: boolean
  onClose: () => void
  onAdd: (items: AdminItem[]) => void
}) {
  const { t, i18n } = useTranslation()
  const gp = useGp()
  const phone = usePhone()
  // The forge's starting name: '' from the toolbar, the search text from "Create it".
  const [creating, setCreating] = useState<string | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  // RYT-193 (P11 A): the Forge picks storeroom items that fit the shop; they arrive ticked here.
  const Propose = useAiTools()?.Propose
  const [search, setSearch] = useState('')
  // RYT-108: "show all" unmounts itself; focus moves to the first tile of the expanded list.
  const grid = useRef<HTMLDivElement>(null)
  const focusGrid = useRef(false)
  useEffect(() => {
    if (!focusGrid.current) return
    focusGrid.current = false
    grid.current?.querySelector<HTMLElement>('.pick-tile')?.focus()
  })
  const [category, setCategory] = useState<ItemCategory | 'all'>('all')
  const taken = new Set(shop.listings.map((l) => l.definition_id))
  const available = items.filter((i) => !taken.has(i.id))
  const selection = available.filter((item) => picked.includes(item.id))
  const needle = search.trim().toLocaleLowerCase()
  const visible = available.filter(
    (i) => (category === 'all' || i.category === category) && matchesName(i, needle),
  )
  // A search without results turns the one Create action into "Create <search>".
  const missing = needle && visible.length === 0 ? search.trim() : null
  // Picks the filter hides still count; the dock says so and can bring them back.
  const hidden = selection.filter((item) => !visible.includes(item)).length
  const close = () => {
    if (busy) return
    setPicked([])
    setSearch('')
    onClose()
  }
  // The picker keeps its entry while the item editor is open over it; Back closes the editor first.
  useBackToClose(opened, close)
  if (creating !== null)
    return (
      <DefinitionEditor
        campaignId={campaignId}
        definition={null}
        initialName={creating}
        onClose={() => setCreating(null)}
        onSaved={(item) => {
          setCreating(null)
          setSearch('')
          setCategory('all')
          setPicked((ids) => [...ids, item.id])
        }}
      />
    )
  return (
    <Drawer.Root
      opened={opened}
      onClose={close}
      position={phone ? 'bottom' : 'right'}
      size={phone ? '92%' : 'lg'}
    >
      <Drawer.Overlay />
      <Drawer.Content>
        <Drawer.Header className="pick-header">
          <Drawer.Title className="pick-title">
            {t('admin.listing.pickTitle', { shop: shop.name })}
          </Drawer.Title>
          <Drawer.CloseButton aria-label={t('common.close')} size={44} />
          <div className="pick-toolbar">
            {available.length > 0 && (
              <TextInput
                className="pick-search"
                aria-label={t('admin.listing.pickSearch')}
                placeholder={t('admin.listing.pickSearch')}
                leftSection={<Search size={16} aria-hidden="true" />}
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
                data-autofocus
              />
            )}
            <Button
              variant="light"
              disabled={busy}
              onClick={() => setCreating(missing ?? '')}
              leftSection={<Hammer size={16} aria-hidden="true" />}
              className="pick-create"
            >
              <span className="user-copy">
                {missing
                  ? t('admin.listing.createNamed', { name: missing })
                  : t('admin.listing.toForge')}
              </span>
            </Button>
          </div>
        </Drawer.Header>
        <Drawer.Body>
          <Stack gap="md">
            {Propose && available.length > 0 && (
              <Propose
                kind="shop"
                context={shop.name}
                subject={{ shopId: shop.id }}
                disabled={busy}
                describe={(proposal) => {
                  if (proposal.kind !== 'shop') return null
                  const found = available.filter((item) => proposal.itemIds.includes(item.id))
                  return found.length
                    ? t('aiForge.propose.items', {
                        count: found.length,
                        names: found.map((item) => item.name).join(', '),
                      })
                    : t('aiForge.propose.none')
                }}
                usable={(proposal) =>
                  proposal.kind === 'shop' &&
                  available.some((item) => proposal.itemIds.includes(item.id))
                }
                onProposal={(proposal) => {
                  if (proposal.kind !== 'shop') return
                  const ids = available
                    .filter((item) => proposal.itemIds.includes(item.id))
                    .map((item) => item.id)
                  setPicked((current) => [...new Set([...current, ...ids])])
                  setCategory('all')
                  setSearch('')
                }}
              />
            )}
            {available.length === 0 ? (
              <EmptyNote icon={PackageOpen}>{t('admin.listing.noItems')}</EmptyNote>
            ) : (
              <>
                <div className="kind-filter" role="group" aria-label={t('shop.filterKind')}>
                  {(['all', ...itemCategories] as const)
                    .filter((c) => c === 'all' || available.some((i) => i.category === c))
                    .map((c) => (
                      <UnstyledButton
                        key={c}
                        className="category-chip"
                        aria-pressed={category === c}
                        onClick={() => setCategory(c)}
                      >
                        {t(`inventory.category.${c}`)}
                      </UnstyledButton>
                    ))}
                </div>
                {visible.length > 0 ? (
                  <div
                    ref={grid}
                    className="pick-grid"
                    role="group"
                    aria-label={t('admin.listing.pickGroup')}
                  >
                    {visible.map((item) => {
                      const on = picked.includes(item.id)
                      return (
                        <UnstyledButton
                          key={item.id}
                          className="pick-tile"
                          aria-pressed={on}
                          disabled={busy}
                          onClick={() =>
                            setPicked(
                              on ? picked.filter((id) => id !== item.id) : [...picked, item.id],
                            )
                          }
                        >
                          <ItemGlyph
                            imagePath={item.image_path}
                            icon={item.icon}
                            rarity={item.rarity}
                            size={24}
                          />
                          <span className="pick-tile-name user-copy">
                            {localizedName(item, i18n.language)}
                          </span>
                          <span className="pick-tile-value">
                            {item.value_gp === null
                              ? t('admin.listing.noValueShort')
                              : t('gold.amount', { value: gp(item.value_gp) })}
                          </span>
                          {on && (
                            <span className="pick-tile-check" aria-hidden="true">
                              <Check size={16} />
                            </span>
                          )}
                        </UnstyledButton>
                      )
                    })}
                  </div>
                ) : (
                  <div className="pick-none">
                    <EmptyNote icon={Search}>
                      {missing
                        ? t('admin.listing.noMatch', { search: missing })
                        : t('shop.noMatches')}
                    </EmptyNote>
                  </div>
                )}
              </>
            )}
            <div className="pick-dock">
              {/* Inside the sticky dock so the failure stays visible above the retry action. */}
              {error && (
                <Alert color="red" role="alert" mb="xs">
                  {error}
                </Alert>
              )}
              <Button
                size="lg"
                fullWidth
                disabled={selection.length === 0 && !busy}
                aria-disabled={busy || selection.length === 0}
                aria-busy={busy}
                leftSection={busy ? <Loader size={16} /> : undefined}
                onClick={() => {
                  if (!busy && selection.length > 0) onAdd(selection)
                }}
              >
                {selection.length === 0
                  ? t('admin.listing.pickNone')
                  : t('admin.listing.pickAdd', { count: selection.length })}
              </Button>
              {hidden > 0 ? (
                <div className="pick-hidden">
                  <Text size="sm">{t('admin.listing.pickHidden', { count: hidden })}</Text>
                  <Button
                    variant="subtle"
                    size="compact-sm"
                    mih={44}
                    onClick={() => {
                      setSearch('')
                      setCategory('all')
                      focusGrid.current = true
                    }}
                  >
                    {t('admin.listing.pickShowAll')}
                  </Button>
                </div>
              ) : (
                <Text size="xs" c="dimmed" ta="center" mt={4}>
                  {t('admin.listing.pickHelp')}
                </Text>
              )}
            </div>
          </Stack>
        </Drawer.Body>
      </Drawer.Content>
    </Drawer.Root>
  )
}
