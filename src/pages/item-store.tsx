import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  ActionIcon,
  Button,
  Loader,
  Menu,
  Group,
  Popover,
  Radio,
  Select,
  Stack,
  Tabs,
  Text,
  TextInput,
  UnstyledButton,
} from '@mantine/core'
import { useElementSize } from '@mantine/hooks'
import { Drawer } from '@/shared/ui/overlays'
import { WhenGone } from '@/shared/ui/when-gone'
import { DmPanelTitle } from '@/features/campaigns'
import { usePhone } from '@/shared/ui/use-viewport'
import { FilterLine, StatusRail } from '@/shared/ui/rail-line'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowDownUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  FileInput,
  GitMerge,
  ImageDown,
  Inbox,
  LayoutGrid,
  List,
  PackagePlus,
  Users,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Table2,
  X,
} from 'lucide-react'
import { useImportLauncher } from '@/shared/ui/import-launcher-context'
import { PackImagesContext } from '@/shared/ui/pack-images-context'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import {
  catalogueQuery,
  kept,
  DefinitionEditor,
  DeleteItemDialog,
  filterCount,
  filterItems,
  ItemThing,
  ItemSheet,
  itemCategories,
  MergeItems,
  noFilter,
  PackFinds,
  PackChoice,
  TakePackItemsSwitch,
  useCopyPackPictures,
  ProposalReview,
  readOrder,
  readView,
  rosterQuery,
  sortItems,
  storeSorts,
  StoreFilters,
  StarterNotice,
  useItemTemplate,
  useItemText,
  usePendingProposalCount,
  type EditorStart,
  type GiveOutcome,
  type ItemCategory,
  type ItemDefinition,
  type StoreFilter,
  type StoreOrder,
  type StoreView,
} from '@/features/inventory'
import { ItemReference } from '@/features/economy'
import { CatalogueShopPicker } from '@/features/shops'
import { newRequestId } from '@/shared/lib/request-id'
import { rankSearch } from '@/shared/lib/search-rank'
import { localizedName } from '@/shared/lib/translations'
import { StoreCards, StoreList, StoreTable } from './item-store-views'
import { GiftGlyph } from '@/shared/ui/glyphs/drawings/gift'
import { LoadError } from '@/shared/ui/load-error'
import { tabRow } from '@/shared/ui/tab-row'
import { useCartWaiting, useLootTools } from '@/shared/ui/loot-context'
import { footRoom } from '@/shared/ui/foot-room'
import './item-store.css'

const viewKey = 'rytta-store-view'
const orderKey = 'rytta-store-order'
const remembered = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* The choice still applies in memory. */
  }
}

/** The item opens beside the list once the panel holds a 26rem list and a 24rem pane. */
const paneFrom = 832
/** Below this the toolbar takes two rows: find, view and ··· above; order, filters, share and create
 * below. */
const oneRowFrom = 1120
const compactBelow = 700
const viewIcons = { list: List, table: Table2, cards: LayoutGrid } as const
const viewLabels = {
  list: 'store.viewList',
  table: 'store.viewTable',
  cards: 'store.viewCards',
} as const
/**
 * Sort beside Filters (P4 A): the button names the order in force; its dropdown holds the order and
 * the direction as two radio groups, and a choice applies at once. Two-row toolbars show only the
 * button's glyph; its name still says the order.
 */
function SortControl({
  order,
  onOrder,
  compact,
}: {
  order: StoreOrder
  onOrder: (order: StoreOrder) => void
  compact: boolean
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <Popover
      opened={open}
      onChange={setOpen}
      position="bottom-end"
      withinPortal
      trapFocus
      returnFocus
      shadow="md"
      // The button owns aria-expanded; the dropdown names itself "Sort by".
      withRoles={false}
    >
      <Popover.Target>
        <Button
          variant="default"
          className="store-tool store-sort-button"
          data-compact={compact || undefined}
          leftSection={<ArrowDownUp size={16} aria-hidden="true" />}
          aria-label={t('store.sortCurrent', {
            order: t(sortLabel(order.sort)),
            direction: t(directionLabel(order)),
          })}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          {!compact && t(sortLabel(order.sort))}
        </Button>
      </Popover.Target>
      <Popover.Dropdown role="dialog" aria-label={t('store.sort')} className="store-sort">
        <Stack gap="md">
          <Radio.Group
            label={t('store.sort')}
            value={order.sort}
            // A new order starts from A or from the lowest value.
            onChange={(sort) => onOrder({ sort: sort as StoreOrder['sort'], descending: false })}
          >
            <div className="store-sort-options">
              {storeSorts.map((sort) => (
                <Radio key={sort} value={sort} label={t(sortLabel(sort))} />
              ))}
            </div>
          </Radio.Group>
          <Radio.Group
            label={t('store.direction')}
            value={order.descending ? 'desc' : 'asc'}
            onChange={(value) => onOrder({ ...order, descending: value === 'desc' })}
          >
            <div className="store-sort-options">
              <Radio value="asc" label={t(directionLabel(order, false))} />
              <Radio value="desc" label={t(directionLabel(order, true))} />
            </div>
          </Radio.Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}

const sortLabel = (sort: StoreOrder['sort']) =>
  `store.sort${sort[0]!.toUpperCase()}${sort.slice(1)}` as 'store.sortName'
const directionLabel = (order: StoreOrder, descending = order.descending) =>
  order.sort === 'name'
    ? descending
      ? 'store.order.descName'
      : 'store.order.ascName'
    : order.sort === 'value' || order.sort === 'weight'
      ? descending
        ? 'store.order.descNumber'
        : 'store.order.ascNumber'
      : descending
        ? 'store.order.desc'
        : 'store.order.asc'

/** RYT-027 item storeroom, RYT-206 across the whole panel: list, table or cards of the campaign's
 * items inside the DM Command Center. An item opens beside the list on wide panels and in a sheet
 * otherwise; giving, editing and the rest start there. `?create=<characterId>` opens "new item
 * for". */
export function ItemStore({ campaignId }: { campaignId: string }) {
  const { state } = useAuth()
  const { t, i18n } = useTranslation()
  const importer = useImportLauncher()
  const describe = Boolean(useAiTools()?.ForgePanel)
  const text = useItemText()
  const [params, setParams] = useSearchParams()
  const query = useQuery(catalogueQuery(state.user!.id, campaignId))
  const roster = useQuery(rosterQuery(state.user!.id, campaignId))
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<ItemCategory | 'all'>('all')
  const [filter, setFilter] = useState<StoreFilter>(noFilter)
  const [order, setOrderState] = useState<StoreOrder>(() => readOrder(remembered(orderKey)))
  const [view, setViewState] = useState<StoreView>(() => readView(remembered(viewKey)))
  const [filtering, setFiltering] = useState(false)
  const [editor, setEditor] = useState<{
    item: ItemDefinition | null
    give?: string[]
    start?: EditorStart
  } | null>(null)
  const [sheetId, setSheetId] = useState<string | null>(null)
  const loot = useLootTools()
  const cartWaiting = useCartWaiting()
  const [managing, setManaging] = useState(false)
  const [mergeSource, setMergeSource] = useState<string | null>(null)
  const [shop, setShop] = useState<ItemDefinition | null>(null)
  const [removing, setRemoving] = useState<ItemDefinition | null>(null)
  // RYT-105: proposal review and duplicate merges. RYT-228: what Players take, in its own sheet.
  const [takes, setTakes] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  // RYT-184: the group "In your packs" under the list, read only while the search has 2+ characters.
  const [packsShown, setPackShown] = useState(false)
  const [merging, setMerging] = useState<ItemDefinition | null>(null)
  const pendingProposals = usePendingProposalCount(campaignId, true)
  const template = useItemTemplate(campaignId)
  const templateRequests = useRef(new Map<string, string>())
  const nameOf = text.nameOf
  // Every message gets a serial, so the same sentence said twice is announced and shown again.
  const [notice, setNoticeState] = useState<{
    text: string
    tone: 'ok' | 'warn'
    serial: number
  } | null>(null)
  const noticeSerial = useRef(0)
  const setNotice = (next: { text: string; tone: 'ok' | 'warn' } | null) =>
    setNoticeState(next && { ...next, serial: ++noticeSerial.current })
  const phone = usePhone()
  const { ref: sizeRef, width } = useElementSize<HTMLElement>()
  const { ref: stickyRef, height: stickyHeight } = useElementSize<HTMLDivElement>()
  const pane = !phone && width >= paneFrom
  const twoRows = phone || (width > 0 && width < oneRowFrom)
  // Narrow two-row toolbars (tablets, phones) show Sort as its glyph and New item as "New".
  const compact = phone || (width > 0 && width < compactBelow)
  // Overlays opened from a menu would otherwise "restore" focus to a menu item that no longer
  // exists. Remember the visible trigger and return focus there (RYT-027 F1).
  const trigger = useRef<HTMLElement | null>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const returnFocus = () =>
    requestAnimationFrame(() =>
      (trigger.current?.isConnected ? trigger.current : menuButton.current)?.focus(),
    )
  const rememberTrigger = (target: HTMLElement | null) => {
    trigger.current = target
  }
  // Run the chosen menu action only after the menu has closed and returned focus to its button,
  // so the overlay that opens next remembers a real element (RYT-027 review F1).
  const pendingAction = useRef<(() => void) | null>(null)
  const later = (run: () => void) => {
    pendingAction.current = run
  }
  const runPending = () => {
    const run = pendingAction.current
    pendingAction.current = null
    run?.()
  }
  // `?create=<characterId>` opens "new item for" on load and whenever the link changes while the
  // storeroom is already mounted (RYT-027 R2-2). Closing the editor removes the parameter.
  const createFor = params.get('create')
  const [seenCreate, setSeenCreate] = useState<string | null>(null)
  if (createFor !== seenCreate) {
    setSeenCreate(createFor)
    if (createFor) setEditor({ item: null, give: [createFor] })
  }
  // RYT-228: `?view=packs` shows every pack item as a mirror list; `show=hidden` and
  // `preset=basic` open it on the hidden items or with the basic set ticked.
  const tab = params.get('view') === 'packs' ? 'packs' : 'store'
  const pickShow = params.get('show') === 'hidden' ? 'hidden' : 'all'
  const pickPreset = params.get('preset') === 'basic' ? 'basic' : undefined
  const pickPack = params.get('pack')
  // Ticks waiting in "In the packs" survive a look at the storeroom: the view stays mounted
  // (hidden) once opened, and switching tabs keeps its link parameters.
  const [packsSeen, setPacksSeen] = useState(tab === 'packs')
  if (tab === 'packs' && !packsSeen) setPacksSeen(true)
  const switchTab = (next: string | null) =>
    setParams((current) => {
      const out = new URLSearchParams(current)
      if (next === 'packs') out.set('view', 'packs')
      else out.delete('view')
      return out
    })
  /** A button that opens the packs view anew (with a preset), then focuses its tab. */
  const openPacks = (extra: Record<string, string> = {}) => {
    setParams((current) => {
      const out = new URLSearchParams(current)
      for (const key of ['show', 'preset', 'pack']) out.delete(key)
      out.set('view', 'packs')
      for (const [key, value] of Object.entries(extra)) out.set(key, value)
      return out
    })
    focusPacks.current = true
  }
  const focusPacks = useRef(false)
  const packsTab = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // The button that opened the packs view is gone with the storeroom; its tab takes focus.
    if (tab !== 'packs' || !focusPacks.current) return
    focusPacks.current = false
    packsTab.current?.focus()
  }, [tab])
  // RYT-179: `?do=new` (from the quick switcher) acts once and leaves the URL, so a reload or Back
  // never repeats it. `?do=loot` is the cart's (app/loot-host.tsx).
  const due = params.get('do') === 'new' ? 'new' : null
  const [seenAction, setSeenAction] = useState<string | null>(null)
  if (due !== seenAction) {
    setSeenAction(due)
    if (due) setEditor({ item: null })
  }
  useEffect(() => {
    if (!due) return
    trigger.current = null
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('do')
        return next
      },
      { replace: true },
    )
  }, [due, setParams])
  // "/" jumps to the item search from anywhere on the screen, as in the glossary and the bestiary.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      searchInput.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  const setView = (next: StoreView) => {
    setViewState(next)
    remember(viewKey, next)
  }
  const setOrder = (next: StoreOrder) => {
    setOrderState(next)
    remember(orderKey, JSON.stringify(next))
  }
  const all = useMemo(() => kept(query.data ?? []).filter((item) => !item.archived), [query.data])
  // RYT-257: `?item=` opens one item. The address drops it first and the sheet opens after, so Back
  // closes the sheet (never opens it again) and the same link works twice.
  const askedItem = params.get('item')
  const [wanted, setWanted] = useState<string | null>(null)
  if (askedItem && askedItem !== wanted) setWanted(askedItem)
  useEffect(() => {
    if (!askedItem) return
    trigger.current = null
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('item')
        next.delete('view')
        return next
      },
      { replace: true },
    )
  }, [askedItem, setParams])
  if (wanted && !askedItem && query.data) {
    const found = all.some((item) => item.id === wanted)
    if (found || !query.isFetching) {
      setWanted(null)
      if (found) setSheetId(wanted)
      else
        setNoticeState((last) => ({
          text: t('items.change.gone'),
          tone: 'warn',
          // Between two of the counter's numbers: never the serial of another message.
          serial: (last?.serial ?? 0) + 0.5,
        }))
    }
  }
  // RYT-223: pack items brought in before pictures were copied still show the pack's by key.
  const packPictures = useContext(PackImagesContext).item
  const copyPictures = useCopyPackPictures(campaignId)
  const uncopied = all.flatMap((item) => {
    const packPath = !item.image_path && item.basic_key ? packPictures.get(item.basic_key) : null
    return packPath ? [{ definitionId: item.id, packPath }] : []
  })
  // The menu closes on the click: the notice says the copy is running until it ends.
  const copyPackPictures = () => {
    setNotice({ tone: 'ok', text: t('store.pictures.copying') })
    copyPictures.mutate(uncopied, {
      onSuccess: ({ copied, failed }) =>
        setNotice(
          failed
            ? {
                tone: 'warn',
                text: copied
                  ? `${t('store.pictures.partial', { count: copied })} ${t('store.pictures.failed', { count: failed })}`
                  : t('store.pictures.noneCopied', { count: failed }),
              }
            : { tone: 'ok', text: t('store.pictures.copied', { count: copied }) },
        ),
      onError: () => setNotice({ tone: 'warn', text: t('store.pictures.error') }),
    })
  }
  const toggleTemplate = (item: ItemDefinition) => {
    const next = !item.is_template
    const key = `${item.id}:${item.revision}:${next}`
    if (!templateRequests.current.has(key)) templateRequests.current.set(key, newRequestId())
    template.mutate(
      {
        definitionId: item.id,
        template: next,
        revision: item.revision,
        requestId: templateRequests.current.get(key)!,
      },
      {
        onSuccess: () =>
          setNotice({
            tone: 'ok',
            text: t(next ? 'items.template.on' : 'items.template.off', { name: nameOf(item) }),
          }),
        onError: (error) =>
          setNotice({
            tone: 'warn',
            text: t(error.message === 'stale' ? 'inventory.error.stale' : 'items.template.error'),
          }),
      },
    )
  }
  const searched = useMemo(
    () =>
      search.trim()
        ? rankSearch(all, search, (item) => [item.name, localizedName(item, i18n.language)])
        : all,
    [all, search, i18n.language],
  )
  // The category tabs count what the search and the filters leave in each category.
  const narrowed = useMemo(() => filterItems(searched, 'all', filter), [searched, filter])
  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of narrowed) map.set(item.category, (map.get(item.category) ?? 0) + 1)
    return map
  }, [narrowed])
  const rarityCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of filterItems(searched, category, { ...filter, rarities: [] }))
      map.set(item.rarity, (map.get(item.rarity) ?? 0) + 1)
    return map
  }, [searched, category, filter])
  const items = useMemo(() => {
    const inCategory = filterItems(narrowed, category, noFilter)
    // While searching, the best matches come first; otherwise the chosen order.
    return search.trim() ? inCategory : sortItems(inCategory, order, i18n.language)
  }, [narrowed, category, order, search, i18n.language])
  const presentCategories = useMemo(
    () => itemCategories.filter((key) => all.some((item) => item.category === key)),
    [all],
  )
  const packSearch = search.trim().length >= 2 && Boolean(query.data)
  const sheetItem = sheetId ? (all.find((item) => item.id === sheetId) ?? null) : null
  const closeEditor = () => {
    setEditor(null)
    // A `?create=` link has no visible opener; fall back to the menu button.
    if (params.has('create')) trigger.current = null
    returnFocus()
    if (params.has('create'))
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          next.delete('create')
          return next
        },
        { replace: true },
      )
  }
  const saved = (item: ItemDefinition, outcome?: GiveOutcome, repriced?: number) => {
    closeEditor()
    if (outcome?.kept)
      setNotice({ tone: 'ok', text: t('secret.store.kept', { name: nameOf(item) }) })
    else if (repriced)
      setNotice({
        tone: 'ok',
        text: t('lifecycle.syncDone', { name: nameOf(item), count: repriced }),
      })
    else if (outcome?.failed.length)
      setNotice({
        tone: 'warn',
        text: t('store.givePartial', { name: nameOf(item), names: outcome.failed.join(', ') }),
      })
    else if (outcome?.given.length)
      setNotice({
        tone: 'ok',
        text: t('store.createdFor', { name: nameOf(item), names: outcome.given.join(', ') }),
      })
    else setNotice({ tone: 'ok', text: t('catalogue.savedName', { name: nameOf(item) }) })
  }
  const filterParts = [
    ...filter.rarities.map((rarity) => t(`inventory.rarity.${rarity}`)),
    filter.templates ? t('items.template.mark') : null,
    filter.price === 'priced'
      ? t('store.filter.priced')
      : filter.price === 'unpriced'
        ? t('store.noValue')
        : null,
  ].filter(Boolean)
  const filtersActive = category !== 'all' || search.trim().length > 0 || filterCount(filter) > 0
  const activeFilters = filterCount(filter)
  const clearAll = () => {
    setSearch('')
    setCategory('all')
    setFilter(noFilter)
  }
  const openItem = (item: ItemDefinition, from: HTMLElement | null) => {
    rememberTrigger(from)
    setSheetId(item.id)
  }
  const closeSheet = () => {
    setSheetId(null)
    returnFocus()
  }
  const startEditor = (start: EditorStart, from?: HTMLElement | null) => {
    if (from !== undefined) rememberTrigger(from)
    setEditor({ item: null, start })
  }
  const countText =
    items.length === all.length
      ? t('store.count', { count: all.length })
      : t('store.countOf', { shown: items.length, count: all.length })

  const searchField = (
    <TextInput
      className="store-search"
      ref={searchInput}
      type="search"
      enterKeyHint="go"
      aria-label={t('catalogue.search')}
      placeholder={t('store.searchPlaceholder')}
      rightSectionWidth={48}
      leftSection={<Search size={16} aria-hidden="true" />}
      value={search}
      onChange={(event) => setSearch(event.currentTarget.value)}
      onKeyDown={(event) => {
        // Escape clears the search first, then closes the open pane; focus stays here.
        if (event.key === 'Escape' && (search || (pane && sheetItem))) {
          event.preventDefault()
          if (search) setSearch('')
          else setSheetId(null)
          return
        }
        // Enter opens the best match.
        if (event.key !== 'Enter' || event.nativeEvent.isComposing || !items[0]) return
        event.preventDefault()
        openItem(items[0], searchInput.current)
      }}
      rightSection={
        search ? (
          <ActionIcon
            variant="subtle"
            size={44}
            aria-label={t('store.clearSearch')}
            onClick={() => {
              setSearch('')
              searchInput.current?.focus()
            }}
          >
            <X size={16} aria-hidden="true" />
          </ActionIcon>
        ) : null
      }
    />
  )
  const viewToggle = all.length > 0 && (
    <div ref={tabRow} className="key-strip" role="group" aria-label={t('store.view')}>
      {(['list', 'table', 'cards'] as const).map((key) => {
        const Icon = viewIcons[key]
        return (
          <ActionIcon
            key={key}
            variant="subtle"
            size={44}
            aria-pressed={view === key}
            aria-label={t(viewLabels[key])}
            title={t(viewLabels[key])}
            onClick={() => setView(key)}
          >
            <Icon size={18} aria-hidden="true" />
          </ActionIcon>
        )
      })}
    </div>
  )
  const sortMenu = all.length > 0 && (
    <SortControl order={order} onOrder={setOrder} compact={compact} />
  )
  const filtersButton = all.length > 0 && (
    <Button
      variant="default"
      className="store-tool store-filters-button"
      data-active={activeFilters > 0 || undefined}
      leftSection={<SlidersHorizontal size={16} aria-hidden="true" />}
      onClick={(event) => {
        rememberTrigger(event.currentTarget)
        setFiltering(true)
      }}
    >
      {t('store.filters')}
      {activeFilters > 0 && (
        <>
          <span className="store-filters-count tabular" aria-hidden="true">
            {activeFilters}
          </span>
          <span className="visually-hidden">
            {t('store.filtersActive', { count: activeFilters })}
          </span>
        </>
      )}
    </Button>
  )
  const lootButton = loot && all.length > 0 && (
    <Button
      variant="default"
      className="store-tool store-loot"
      leftSection={<GiftGlyph size={18} aria-hidden="true" />}
      onClick={() => loot.open()}
    >
      <span className="store-loot-words">
        {t('loot.open')}
        {cartWaiting && <small>{cartWaiting}</small>}
      </span>
    </Button>
  )
  // P3 B: New item, with the other ways to create one beside it.
  const createButton = (
    <div className="btn-split store-create">
      <Button
        className="store-create-main"
        leftSection={<Plus size={18} aria-hidden="true" />}
        aria-label={compact ? t('catalogue.create') : undefined}
        onClick={(event) => startEditor('choose', event.currentTarget)}
      >
        {t(compact ? 'store.createShort' : 'catalogue.create')}
      </Button>
      <Menu position="bottom-end" withinPortal onExitTransitionEnd={runPending}>
        <Menu.Target>
          <ActionIcon
            size={44}
            variant="filled"
            className="store-create-more"
            aria-label={t('store.createWays')}
            title={t('store.createWays')}
            onClick={(event) => rememberTrigger(event.currentTarget)}
          >
            <ChevronDown size={18} aria-hidden="true" />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item
            leftSection={<Plus size={18} aria-hidden="true" />}
            onClick={() => later(() => startEditor('blank'))}
          >
            {t('store.create.blank')}
          </Menu.Item>
          <Menu.Item
            leftSection={<Copy size={18} aria-hidden="true" />}
            onClick={() => later(() => startEditor('existing'))}
          >
            {t('store.create.existing')}
          </Menu.Item>
          {describe && (
            <Menu.Item
              leftSection={<Sparkles size={18} aria-hidden="true" />}
              onClick={() => later(() => startEditor('describe'))}
            >
              {t('store.create.describe')}
            </Menu.Item>
          )}
          {importer && (
            <Menu.Item
              leftSection={<FileInput size={18} aria-hidden="true" />}
              onClick={() => later(() => importer.open('item'))}
            >
              {t('aiImport.open')}
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
    </div>
  )
  const moreMenu = (
    <Menu
      position="bottom-end"
      withinPortal
      withInitialFocusPlaceholder={false}
      onExitTransitionEnd={runPending}
    >
      <Menu.Target>
        <ActionIcon
          ref={menuButton}
          variant="default"
          size={44}
          className="store-more"
          onClick={() => rememberTrigger(menuButton.current)}
          aria-label={t('store.menu')}
          title={t('common.moreActions')}
        >
          <Ellipsis size={20} aria-hidden="true" />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          leftSection={<Users size={18} aria-hidden="true" />}
          onClick={() => later(() => setTakes(true))}
        >
          {t('store.takes')}
        </Menu.Item>
        <Menu.Item
          leftSection={<GitMerge size={18} aria-hidden="true" />}
          onClick={() =>
            later(() => {
              setMergeSource(null)
              setManaging(true)
            })
          }
        >
          {t('loot.manage')}
        </Menu.Item>
        {uncopied.length > 0 && (
          <Menu.Item
            leftSection={
              copyPictures.isPending ? (
                <Loader size={16} />
              ) : (
                <ImageDown size={18} aria-hidden="true" />
              )
            }
            disabled={copyPictures.isPending}
            onClick={() => later(copyPackPictures)}
          >
            {t('store.pictures.copy', { count: uncopied.length })}
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  )
  const viewProps = {
    items,
    openId: sheetItem?.id ?? null,
    pane,
    onOpen: (item: ItemDefinition, from: HTMLElement) => openItem(item, from),
    onMove: (item: ItemDefinition, to: HTMLElement) => {
      // Escape from the pane returns to the item the arrows reached, not the first one clicked.
      rememberTrigger(to)
      if (sheetItem) setSheetId(item.id)
    },
  }
  const renderSheet = (item: ItemDefinition, placement: 'pane' | 'sheet') => (
    <ItemSheet
      key={item.id}
      placement={placement}
      campaignId={campaignId}
      item={item}
      onClose={closeSheet}
      onEdit={() => {
        setSheetId(null)
        setEditor({ item })
      }}
      onShop={() => {
        setSheetId(null)
        setShop(item)
      }}
      onMerge={() => {
        setSheetId(null)
        setMerging(item)
      }}
      onDelete={() => {
        setSheetId(null)
        setRemoving(item)
      }}
      onTemplate={() => {
        setSheetId(null)
        toggleTemplate(item)
        returnFocus()
      }}
      onShare={() => {
        setSheetId(null)
        loot?.open({ item: item.id }, trigger.current)
      }}
      reference={<ItemReference campaignId={campaignId} definitionId={item.id} />}
      onGiven={(character, quantity, onScreen) => {
        if (onScreen) setSheetId(null)
        setNotice({
          tone: 'ok',
          text:
            quantity > 1
              ? t('store.givenMany', { name: nameOf(item), character, count: quantity })
              : t('store.givenOne', { name: nameOf(item), character }),
        })
        if (onScreen) returnFocus()
      }}
    />
  )

  return (
    <section
      ref={sizeRef}
      aria-labelledby="store-heading"
      className="item-store"
      style={{ '--store-sticky-h': `${Math.round(stickyHeight) + 16}px` } as CSSProperties}
    >
      <DmPanelTitle panel="items" id="store-heading" />
      <Tabs value={tab} onChange={switchTab} keepMounted className="store-tabs">
        <Tabs.List aria-label={t('store.view.label')}>
          <Tabs.Tab value="store">{t('store.view.store')}</Tabs.Tab>
          <Tabs.Tab value="packs" ref={packsTab}>
            {t('store.view.packs')}
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="packs" pt="md">
          {packsSeen && (
            <PackChoice
              key={`${pickShow}-${pickPreset ?? ''}-${pickPack ?? ''}`}
              campaignId={campaignId}
              definitions={query.data ?? []}
              initialShow={pickShow}
              initialPreset={pickPreset}
              initialPacks={pickPack ? [pickPack] : []}
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="store">
          {/* RYT-246: the basic set a new campaign started with, with Deshacer, until closed. */}
          <StarterNotice
            campaignId={campaignId}
            onLeave={(said) => {
              if (said) setNotice({ tone: 'ok', text: said })
              // The line held focus: the storeroom's heading takes it (no keyboard pops up).
              requestAnimationFrame(() => document.getElementById('store-heading')?.focus())
            }}
          />
          <div className="store-sticky" ref={stickyRef}>
            {twoRows ? (
              <>
                <div className="store-find">
                  {searchField}
                  {viewToggle}
                  {moreMenu}
                </div>
                <div className="store-find store-find-second" data-compact={compact || undefined}>
                  {sortMenu}
                  {filtersButton}
                  {!compact && <span className="store-tools-gap" aria-hidden="true" />}
                  {!phone && lootButton}
                  {createButton}
                </div>
              </>
            ) : (
              <div className="store-find">
                {searchField}
                {viewToggle}
                {sortMenu}
                {filtersButton}
                <span className="store-tools-gap" aria-hidden="true" />
                {lootButton}
                {createButton}
                {moreMenu}
              </div>
            )}
            {presentCategories.length > 1 && (
              <div
                ref={tabRow}
                className="key-strip store-categories"
                role="group"
                aria-label={t('store.categories')}
              >
                {(['all', ...presentCategories] as const)
                  .filter((key) => key === 'all' || key === category || counts.has(key))
                  .map((key) => (
                    <UnstyledButton
                      key={key}
                      aria-pressed={category === key}
                      onClick={() => setCategory(key)}
                    >
                      <span>{t(`inventory.category.${key}`)}</span>
                      <span className="store-category-count tabular">
                        {key === 'all' ? narrowed.length : (counts.get(key) ?? 0)}
                      </span>
                    </UnstyledButton>
                  ))}
              </div>
            )}
            {filterParts.length > 0 && (
              <FilterLine
                className="store-filter-line"
                text={filterParts.join(' · ')}
                clearLabel={t('store.clearActive')}
                clearName={t('store.clearActiveFilters')}
                onClear={() => setFilter(noFilter)}
              />
            )}
            <StatusRail
              className="store-status"
              text={notice?.text ?? null}
              serial={notice?.serial}
              tone={notice?.tone}
            >
              <ActionIcon
                variant="subtle"
                size={44}
                aria-label={t('common.close')}
                onClick={() => setNotice(null)}
              >
                <X size={16} aria-hidden="true" />
              </ActionIcon>
            </StatusRail>
          </div>
          {pendingProposals > 0 && (
            <UnstyledButton
              className="store-proposals"
              onClick={(event) => {
                rememberTrigger(event.currentTarget)
                setReviewing(true)
              }}
            >
              <Inbox size={18} aria-hidden="true" />
              <span>{t('store.proposals', { count: pendingProposals })}</span>
              <ChevronRight size={18} aria-hidden="true" />
            </UnstyledButton>
          )}
          {query.isPending && (
            <Text role="status" mt="md">
              {t('common.loading')}
            </Text>
          )}
          {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
          {/* Nothing asked for: the first key above says how many there are. */}
          {query.data && all.length > 0 && (
            <p
              className={
                filtersActive || presentCategories.length < 2
                  ? 'store-count'
                  : 'store-count visually-hidden'
              }
            >
              {countText}
            </p>
          )}
          <div
            className="store-work"
            data-pane={(pane && sheetItem && 'open') || undefined}
            onKeyDown={(event) => {
              // Escape from the list closes the open pane and leaves focus on the item.
              if (event.key !== 'Escape' || !pane || !sheetItem || event.defaultPrevented) return
              // Keys from the pane or its portalled ··· menu are the pane's own.
              if (!(event.target as HTMLElement).closest('.store-results')) return
              event.preventDefault()
              setSheetId(null)
            }}
          >
            <div className="store-results">
              {query.data && items.length === 0 && !(packSearch && packsShown) && (
                <Stack align="center" gap="xs" py="xl" className="store-empty">
                  {all.length === 0 && (
                    <ItemThing
                      item={{
                        icon: 'package',
                        category: 'gear',
                        basic_key: 'chest',
                        image_path: null,
                      }}
                      size={128}
                    />
                  )}
                  <Text>
                    {t(
                      all.length
                        ? category === 'all' && activeFilters === 0
                          ? 'store.noMatch'
                          : 'store.noResults'
                        : 'store.empty.packs',
                    )}
                  </Text>
                  {all.length === 0 && (
                    <Group justify="center" gap="xs">
                      {/* "New" above is the one filled button; these two lead to the packs. */}
                      <Button
                        variant="light"
                        leftSection={<PackagePlus size={18} aria-hidden="true" />}
                        onClick={() => openPacks({ preset: 'basic' })}
                      >
                        {t('store.empty.basic')}
                      </Button>
                      <Button variant="default" onClick={() => openPacks()}>
                        {t('store.empty.choose')}
                      </Button>
                    </Group>
                  )}
                  {filtersActive && (
                    <Button variant="subtle" onClick={clearAll}>
                      {t('store.clearFilters')}
                    </Button>
                  )}
                </Stack>
              )}
              {items.length > 0 && view === 'list' && <StoreList {...viewProps} />}
              {items.length > 0 && view === 'table' && (
                <StoreTable {...viewProps} order={order} onOrder={setOrder} />
              )}
              {items.length > 0 && view === 'cards' && <StoreCards {...viewProps} />}
              {packSearch && query.data && (
                <PackFinds
                  campaignId={campaignId}
                  search={search}
                  definitions={query.data}
                  category={category}
                  storeroomEmpty={items.length === 0}
                  fallbackFocus={searchInput}
                  onShown={setPackShown}
                  onAdded={(message) => setNotice({ tone: 'ok', text: message })}
                />
              )}
              {packSearch && packsShown && (
                <Button
                  variant="subtle"
                  className="store-packs-link"
                  rightSection={<ChevronRight size={18} aria-hidden="true" />}
                  onClick={() => openPacks()}
                >
                  {t('store.packsLink')}
                </Button>
              )}
            </div>
            {sheetItem && pane && renderSheet(sheetItem, 'pane')}
          </div>
          {phone && lootButton && (
            <div className="store-loot-dock" data-page-foot="" ref={footRoom}>
              {lootButton}
            </div>
          )}
        </Tabs.Panel>
      </Tabs>

      {filtering && (
        <StoreFilters
          rarityCounts={rarityCounts}
          filter={filter}
          shown={items.length}
          onChange={setFilter}
          onClose={() => {
            setFiltering(false)
            returnFocus()
          }}
        />
      )}
      <WhenGone
        id={sheetId}
        name={sheetItem ? nameOf(sheetItem) : null}
        busy={!query.data || Boolean(removing || merging || editor)}
        onGone={(name) => {
          setSheetId(null)
          trigger.current = null
          setNotice({ tone: 'warn', text: t('store.gone', { name }) })
          returnFocus()
        }}
      />
      {sheetItem && !pane && renderSheet(sheetItem, 'sheet')}
      {editor && (
        <DefinitionEditor
          campaignId={campaignId}
          definition={editor.item}
          start={editor.start ?? 'choose'}
          allowGive
          title={
            editor.give?.length
              ? t('store.createFor', {
                  name: editor.give
                    .map((id) => roster.data?.find((c) => c.id === id)?.name)
                    .filter(Boolean)
                    .join(', '),
                })
              : undefined
          }
          initialGive={editor.give?.filter((id) => roster.data?.some((c) => c.id === id) ?? true)}
          // The storeroom returns focus itself: to the visible trigger, or to the menu button
          // after a `?create=` link, whatever had focus before the link (RYT-027 R3-2).
          returnFocusToOpener={false}
          onClose={closeEditor}
          onSaved={saved}
        />
      )}
      {managing && (
        <Drawer
          opened
          title={t('loot.manage')}
          position={phone ? 'bottom' : 'right'}
          size={phone ? 'auto' : 420}
          onClose={() => {
            setManaging(false)
            returnFocus()
          }}
          returnFocus={false}
          closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        >
          <Stack>
            {all.length > 1 && (
              <>
                <Select
                  label={t('loot.mergeSource')}
                  searchable
                  value={mergeSource}
                  onChange={setMergeSource}
                  data={all.map((item) => ({ value: item.id, label: nameOf(item) }))}
                  limit={40}
                  comboboxProps={{ withinPortal: false }}
                />
                <Button
                  variant="default"
                  leftSection={<GitMerge size={18} />}
                  disabled={!mergeSource}
                  onClick={() => {
                    const source = all.find((item) => item.id === mergeSource)
                    if (source) {
                      setManaging(false)
                      setMerging(source)
                    }
                  }}
                >
                  {t('items.merge.open')}
                </Button>
              </>
            )}
          </Stack>
        </Drawer>
      )}
      {removing && (
        <DeleteItemDialog
          campaignId={campaignId}
          item={removing}
          onClose={() => {
            setRemoving(null)
            returnFocus()
          }}
          onDeleted={(item) => {
            setRemoving(null)
            setSheetId(null)
            // The row is gone: land on the menu button rather than a detached trigger.
            trigger.current = null
            setNotice({ tone: 'ok', text: t('lifecycle.deleted', { name: nameOf(item) }) })
            returnFocus()
          }}
        />
      )}
      {takes && (
        <Drawer
          opened
          title={t('store.takesTitle')}
          position={phone ? 'bottom' : 'right'}
          size={phone ? 'auto' : 420}
          onClose={() => {
            setTakes(false)
            returnFocus()
          }}
          returnFocus={false}
          closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        >
          <TakePackItemsSwitch campaignId={campaignId} />
        </Drawer>
      )}
      {reviewing && (
        <ProposalReview
          campaignId={campaignId}
          items={all}
          onClose={() => {
            setReviewing(false)
            returnFocus()
          }}
          onNotice={(done) => setNotice({ tone: 'ok', text: done })}
        />
      )}
      {merging && (
        <MergeItems
          campaignId={campaignId}
          source={merging}
          items={all}
          onClose={() => {
            setMerging(null)
            returnFocus()
          }}
          onDone={(done) => {
            setMerging(null)
            setSheetId(null)
            // The duplicate's row is gone: land on the menu button.
            trigger.current = null
            setNotice({ tone: 'ok', text: done })
            returnFocus()
          }}
        />
      )}
      {shop && (
        <CatalogueShopPicker
          campaignId={campaignId}
          item={shop}
          onClose={() => {
            setShop(null)
            returnFocus()
          }}
        />
      )}
    </section>
  )
}
