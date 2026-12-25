import { createElement, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Button,
  CloseButton,
  RangeSlider,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Group,
  VisuallyHidden,
} from '@mantine/core'
import { Drawer } from '@/shared/ui/overlays'
import {
  ArrowDownAZ,
  ArrowDownUp,
  LayoutGrid,
  List,
  Search,
  Shapes,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Popover } from '@mantine/core'
import {
  challengeRatings,
  creatureSorts,
  type CreatureFilters,
  type CreatureSort,
} from '@/features/bestiary'
import { FilterLine } from '@/shared/ui/rail-line'
import { usePhone } from '@/shared/ui/use-viewport'
import { directionIcon, directionKey, type BestiaryOrder } from './bestiary-order'
import { SizeScale, TileGroup, TypeTiles } from './bestiary-widgets'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { resourceGlyphs } from '@/shared/ui/glyphs/resources'

const crCount = challengeRatings.length - 1
const crAt = (cr: string) => challengeRatings.indexOf(cr as (typeof challengeRatings)[number])
/** Quick CR bands for the filters: what a DM usually reaches for when building a fight. */
const crTiers = [
  { key: 'minion', range: [0, crAt('1')] },
  { key: 'low', range: [crAt('2'), crAt('4')] },
  { key: 'mid', range: [crAt('5'), crAt('10')] },
  { key: 'high', range: [crAt('11'), crAt('16')] },
  { key: 'epic', range: [crAt('17'), crCount] },
] as const satisfies readonly { key: string; range: readonly [number, number] }[]

/** RYT-204: the bestiary shows its creatures as ruled rows or as picture cards. */
export type BestiaryView = 'list' | 'cards'

const sortIcons: Record<CreatureSort, LucideIcon> = {
  name: ArrowDownAZ,
  cr: CrossedSwordsGlyph,
  ac: resourceGlyphs.armorClass,
  hp: resourceGlyphs.hitPoints,
  initiative: resourceGlyphs.initiative,
  type: Shapes,
}

export function Toolbar({
  packs,
  view,
  setView,
  filters,
  setFilters,
  activeFilters,
  count,
  total,
  add,
  order,
  setOrder,
  onFirst,
  onEnter,
}: {
  /** RYT-094/204: the enabled creature packs and how many creatures each lists. */
  packs: { id: string; title: string; count: number }[]
  view: BestiaryView
  setView: (view: BestiaryView) => void
  filters: CreatureFilters
  setFilters: (next: CreatureFilters) => void
  activeFilters: number
  count: number
  /** How many creatures the whole bestiary has: the search says so, whatever the source. */
  total: number
  /** RYT-262: the "+" that makes or imports a creature, beside the field. */
  add?: ReactNode
  /** RYT-205: the order, set from the Sort button beside Filters; it is not a filter. */
  order: BestiaryOrder
  setOrder: (order: BestiaryOrder) => void
  onFirst: () => void
  onEnter: () => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  // Phones, and screens without room below the button (short or with large text), get a sheet
  // (bottom on phones, side otherwise); the dropdown would be a sliver or open off screen.
  const [sheet, setSheet] = useState(phone)
  const toggle = (button: HTMLElement) => {
    if (!open) {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      setSheet(phone || innerHeight - button.getBoundingClientRect().bottom < 16 * rem)
    }
    setOpen(!open)
  }
  // RYT-184: the sources are segments while they fit in one line, and a list when they do not
  // (several packs, a phone, large text): a second row of segments is never an option.
  const rowRef = useRef<HTMLDivElement>(null)
  const [roomy, setRoomy] = useState(false)
  const segments = 4
  useLayoutEffect(() => {
    const node = rowRef.current
    if (!node) return
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      setRoomy(node.getBoundingClientRect().width >= segments * 6.5 * rem)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [segments])
  const sources = [
    { value: 'campaign', label: t('bestiary.source.campaign') },
    { value: 'all', label: t('bestiary.source.all') },
    { value: 'homebrew', label: t('bestiary.source.own') },
    { value: 'favorites', label: t('bestiary.source.favorites') },
  ]
  // The search names how many creatures the whole bestiary has; a narrow field gets the short form
  // rather than a placeholder cut mid-word.
  const searchRef = useRef<HTMLInputElement>(null)
  const [form, setForm] = useState<'long' | 'short' | 'plain'>('long')
  const placeholderLong = t('bestiary.searchIn', { count: total })
  const placeholderShort = t('bestiary.searchInShort', { count: total })
  useLayoutEffect(() => {
    const input = searchRef.current
    if (!input) return
    const measure = () => {
      const style = getComputedStyle(input)
      const context = document.createElement('canvas').getContext('2d')
      if (!context) return
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      const room =
        input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const fits = (text: string) => context.measureText(text).width <= room
      setForm(fits(placeholderLong) ? 'long' : fits(placeholderShort) ? 'short' : 'plain')
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(input)
    return () => observer.disconnect()
  }, [placeholderLong, placeholderShort])
  const set = (patch: Partial<CreatureFilters>) => setFilters({ ...filters, ...patch })
  const range = filters.crRange ?? [0, crCount]
  // The filters in force as one muted line of words: "Dragón · VD 5–10 · por desafío". Each one is
  // taken off in the Filters sheet; the line's own button clears them all.
  const packTitle = new Map(packs.map((pack) => [pack.id, pack.title]))
  const summary = [
    ...filters.packs.flatMap((id) => {
      const title = packTitle.get(id)
      return title ? [title] : []
    }),
    ...filters.types.map((type) => t(`bestiary.type.${type}`)),
    ...filters.sizes.map((size) => t(`bestiary.size.${size}`)),
    ...(filters.crRange
      ? [
          t('bestiary.filter.crChip', {
            low: challengeRatings[filters.crRange[0]],
            high: challengeRatings[filters.crRange[1]],
          }),
        ]
      : []),
  ]
  const panel = (
    <Stack gap="md" className="bst-filters">
      {/* RYT-204: one pack needs no choice; with several, any combination of them. */}
      {packs.length > 1 && (
        <TileGroup
          legend={t('bestiary.filter.packs')}
          className="bst-choice-tiles bst-pack-tiles"
          multiple
          value={filters.packs}
          onChange={(next) => set({ packs: next })}
          options={packs.map((pack) => ({
            value: pack.id,
            content: (
              <span className="bst-choice">
                <ChestGlyph size={20} aria-hidden="true" />
                <span className="bst-pack-text">
                  <span className="bst-choice-title">{pack.title}</span>
                  <span className="bst-pack-count tabular">
                    {t('bestiary.count', { count: pack.count })}
                  </span>
                </span>
              </span>
            ),
          }))}
        />
      )}
      <div>
        <Text size="sm" fw={600} id="bst-filter-cr">
          {t('bestiary.filter.cr', {
            low: challengeRatings[range[0]],
            high: challengeRatings[range[1]],
          })}
        </Text>
        <RangeSlider
          mt={36}
          mb="lg"
          size="lg"
          thumbSize={28}
          min={0}
          max={crCount}
          step={1}
          minRange={0}
          value={range}
          label={(v) => challengeRatings[v]}
          thumbFromLabel={t('bestiary.filter.crMin')}
          thumbToLabel={t('bestiary.filter.crMax')}
          marks={[0, 4, 8, 13, 18, 23, crCount].map((v) => ({
            value: v,
            label: challengeRatings[v],
          }))}
          onChange={(v) => set({ crRange: v[0] === 0 && v[1] === crCount ? null : v })}
        />
        <div className="bst-tiers" role="group" aria-label={t('bestiary.tier.label')}>
          {crTiers.map((tier) => {
            const on = range[0] === tier.range[0] && range[1] === tier.range[1]
            return (
              <button
                key={tier.key}
                type="button"
                className="bst-tier"
                aria-pressed={on}
                onClick={() => set({ crRange: on ? null : [tier.range[0], tier.range[1]] })}
              >
                <span className="bst-tier-name">{t(`bestiary.tier.${tier.key}`)}</span>
                <span className="bst-tier-range">
                  {t('bestiary.tier.range', {
                    low: challengeRatings[tier.range[0]],
                    high: challengeRatings[tier.range[1]],
                  })}
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <SizeScale
        legend={t('bestiary.filter.sizes')}
        multiple
        value={filters.sizes}
        onChange={(sizes) => set({ sizes })}
      />
      <TypeTiles
        legend={t('bestiary.filter.types')}
        multiple
        value={filters.types}
        onChange={(types) => set({ types })}
      />
      <Group justify="space-between" className="bst-filter-actions">
        <Button
          variant="subtle"
          disabled={activeFilters === 0}
          onClick={() => set({ packs: [], types: [], sizes: [], crRange: null })}
        >
          {t('bestiary.filter.clear')}
        </Button>
        <Button onClick={() => setOpen(false)}>{t('bestiary.filter.done', { count })}</Button>
      </Group>
    </Stack>
  )
  const filterButton = (
    <Button
      variant="default"
      data-active={activeFilters > 0 || undefined}
      leftSection={<SlidersHorizontal size={16} aria-hidden="true" />}
      onClick={(event) => toggle(event.currentTarget)}
      aria-haspopup="dialog"
      aria-expanded={open}
      className="bst-filter-button"
    >
      {/* RYT-204: on phones the glyph alone, so the search, the view and Filters share one row. */}
      <span className="bst-filter-label">{t('bestiary.filter.button')}</span>
      {activeFilters > 0 && (
        <>
          <span className="bst-filter-count tabular" aria-hidden="true">
            {activeFilters}
          </span>
          <span className="visually-hidden">
            {t('bestiary.filter.active', { count: activeFilters })}
          </span>
        </>
      )}
    </Button>
  )
  const filterControl = (
    <>
      <Popover
        opened={open && !sheet}
        onChange={setOpen}
        position="bottom-end"
        width={420}
        trapFocus
        returnFocus
        shadow="md"
        withinPortal
        // The button owns aria-expanded: the filters may open in the sheet instead.
        withRoles={false}
        // Fit the space beside the button and scroll inside: scrolling the page to reach the
        // results button would take the button out of view and hide the dropdown.
        middlewares={{ size: { padding: 8 } }}
      >
        <Popover.Target>{filterButton}</Popover.Target>
        <Popover.Dropdown
          role="dialog"
          aria-label={t('bestiary.filter.title')}
          className="bst-filter-dropdown"
        >
          {panel}
        </Popover.Dropdown>
      </Popover>
      <Drawer
        opened={open && sheet}
        onClose={() => setOpen(false)}
        position={phone ? 'bottom' : 'right'}
        title={t('bestiary.filter.title')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        size={phone ? 'auto' : 440}
        zIndex={320}
        classNames={{ content: 'bst-filter-drawer', body: 'bst-filter-sheet' }}
      >
        {panel}
      </Drawer>
    </>
  )
  const sortControl = <SortControl order={order} setOrder={setOrder} phone={phone} />
  return (
    <>
      <div className="bst-toolbar-search">
        <TextInput
          id="bestiary-search"
          className="bst-search"
          type="search"
          label={t('bestiary.search')}
          classNames={{ label: 'visually-hidden' }}
          ref={searchRef}
          placeholder={
            form === 'long'
              ? placeholderLong
              : form === 'short'
                ? placeholderShort
                : t('bestiary.searchPlaceholder')
          }
          leftSection={<Search size={18} aria-hidden="true" />}
          value={filters.query}
          onChange={(e) => set({ query: e.currentTarget.value })}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              onFirst()
            } else if (e.key === 'Enter') {
              e.preventDefault()
              onEnter()
            } else if (e.key === 'Escape' && filters.query) {
              e.preventDefault()
              set({ query: '' })
            }
          }}
          rightSectionWidth={48}
          rightSection={
            filters.query ? (
              <CloseButton
                size={44}
                aria-label={t('bestiary.searchClear')}
                onClick={() => {
                  set({ query: '' })
                  document.getElementById('bestiary-search')?.focus()
                }}
              />
            ) : undefined
          }
        />
        {/* Beside the field at every width: when the tools take a row of their own, it stays. */}
        {!phone && add}
        <div className="bst-toolbar-tools">
          <SegmentedControl
            className="bst-view"
            aria-label={t('bestiary.view.label')}
            value={view}
            onChange={(next) => setView(next as BestiaryView)}
            data={[
              {
                value: 'list',
                label: (
                  <>
                    <List size={18} aria-hidden="true" />
                    <VisuallyHidden>{t('bestiary.view.list')}</VisuallyHidden>
                  </>
                ),
              },
              {
                value: 'cards',
                label: (
                  <>
                    <LayoutGrid size={18} aria-hidden="true" />
                    <VisuallyHidden>{t('bestiary.view.cards')}</VisuallyHidden>
                  </>
                ),
              },
            ]}
          />
          {!phone && sortControl}
          {!phone && filterControl}
          {phone && add}
        </div>
      </div>
      <div className="bst-toolbar">
        <div className="bst-toolbar-row" ref={rowRef}>
          {roomy ? (
            <SegmentedControl
              className="bst-source"
              aria-label={t('bestiary.source.label')}
              value={filters.source}
              onChange={(v) => set({ source: v as CreatureFilters['source'] })}
              data={sources}
            />
          ) : (
            <Select
              className="bst-source-select"
              aria-label={t('bestiary.source.label')}
              value={filters.source}
              onChange={(v) => v && set({ source: v as CreatureFilters['source'] })}
              allowDeselect={false}
              comboboxProps={{ zIndex: 420 }}
              data={sources}
            />
          )}
          {/* RYT-205: on phones Sort and Filters share the source's row, with their names. */}
          {phone && (
            <div className="bst-toolbar-pair">
              {sortControl}
              {filterControl}
            </div>
          )}
        </div>
        {summary.length > 0 && (
          <FilterLine
            className="bst-filter-line"
            text={summary.join(' · ')}
            clearLabel={t('bestiary.filter.clear')}
            onClear={() => {
              set({ packs: [], types: [], sizes: [], crRange: null })
              // The line goes with its button: focus goes to the Filters button.
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>('.bst-filter-button')?.focus(),
              )
            }}
          />
        )}
      </div>
    </>
  )
}

/**
 * RYT-205: the Sort button beside Filters names the order in force; it opens the six orders and the
 * direction in a dropdown, or in a bottom sheet on phones. A choice applies at once.
 */
function SortControl({
  order,
  setOrder,
  phone,
}: {
  order: BestiaryOrder
  setOrder: (order: BestiaryOrder) => void
  phone: boolean
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const directionId = useId()
  const direction = (descending: boolean) => t(directionKey(order.sort, descending))
  const panel = (
    <Stack gap="md" className="bst-sort">
      <TileGroup
        legend={t('bestiary.sort.label')}
        // The phone sheet's title already says it.
        hideLegend={phone}
        className="bst-choice-tiles bst-sort-tiles"
        value={order.sort}
        // A new order starts from A or from the lowest value.
        onChange={(sort) => setOrder({ sort, descending: false })}
        options={creatureSorts.map((sort) => {
          const Icon = sortIcons[sort]
          return {
            value: sort,
            content: (
              <span className="bst-choice">
                <Icon size={18} aria-hidden="true" />
                <span className="bst-choice-title">{t(`bestiary.sort.${sort}`)}</span>
              </span>
            ),
          }
        })}
      />
      <div>
        <Text size="sm" fw={600} id={directionId}>
          {t('bestiary.sort.direction')}
        </Text>
        <SegmentedControl
          mt={6}
          fullWidth
          className="bst-sort-direction"
          aria-labelledby={directionId}
          value={order.descending ? 'desc' : 'asc'}
          onChange={(value) => setOrder({ ...order, descending: value === 'desc' })}
          data={[
            { value: 'asc', label: direction(false) },
            { value: 'desc', label: direction(true) },
          ]}
        />
      </div>
    </Stack>
  )
  const short = t(`bestiary.sort.short.${order.sort}`)
  const full = t(`bestiary.sort.${order.sort}`)
  const button = (
    <Button
      variant="default"
      // Phones show the order alone ("PG" and its direction): the glyph says it sorts.
      leftSection={phone ? undefined : <ArrowDownUp size={16} aria-hidden="true" />}
      onClick={() => setOpen(!open)}
      aria-haspopup="dialog"
      aria-expanded={open}
      // The name starts with what the button shows (WCAG 2.5.3), then says it whole.
      aria-label={
        short === full
          ? t('bestiary.sort.current', { short, direction: direction(order.descending) })
          : t('bestiary.sort.currentLong', {
              short,
              order: full.toLocaleLowerCase(),
              direction: direction(order.descending).toLocaleLowerCase(),
            })
      }
      className="bst-sort-button"
    >
      {!phone && <span className="bst-sort-label">{t('bestiary.sort.button')}</span>}
      {/* The order in force, short: "PG" and the 9-0 glyph. */}
      <span className="bst-sort-value">
        {short}
        {createElement(directionIcon(order.sort, order.descending), {
          size: 16,
          'aria-hidden': true,
        })}
      </span>
    </Button>
  )
  if (phone)
    return (
      <>
        {button}
        <Drawer
          opened={open}
          onClose={() => setOpen(false)}
          position="bottom"
          title={t('bestiary.sort.label')}
          closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
          size="auto"
          zIndex={320}
          classNames={{ content: 'bst-filter-drawer', body: 'bst-filter-sheet' }}
        >
          {panel}
        </Drawer>
      </>
    )
  return (
    <Popover
      opened={open}
      onChange={setOpen}
      position="bottom-end"
      width={340}
      trapFocus
      returnFocus
      shadow="md"
      withinPortal
      withRoles={false}
    >
      <Popover.Target>{button}</Popover.Target>
      <Popover.Dropdown
        role="dialog"
        aria-label={t('bestiary.sort.label')}
        className="bst-filter-dropdown"
      >
        {panel}
      </Popover.Dropdown>
    </Popover>
  )
}
