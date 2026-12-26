import {
  createElement,
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Button, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import {
  searchKey,
  type CampaignReason,
  type CreatureListItem,
  type CreatureSort,
} from '@/features/bestiary'
import { signed } from '@/shared/lib/signed'
import { usePicture } from '@/shared/ui/use-picture'
import { centreUntilSettled } from '@/shared/ui/centre-until-settled'
import { showTopOf } from '@/shared/ui/scroll-parent'
import { Windowed } from '@/shared/ui/windowed'
import { combatImageQuery } from '../api'
import { BestiaryComparisonToggle } from './bestiary-encounter'
import { directionIcon, directionKey, type BestiaryOrder } from './bestiary-order'
import type { BestiaryView } from './bestiary-toolbar'
import { FavouriteMark } from './bestiary-widgets'
import { typeGlyphs } from './bestiary-glyphs'
import { itemArt } from './creatures'
import { JumpIndex } from './jump-index'
type Grouping = 'letter' | 'type' | null

/**
 * Without a query the list reads like an index: letter rules by name, CR rules by challenge and
 * (RYT-205) type rules by type.
 */
function groupsOf(
  items: CreatureListItem[],
  grouping: Grouping,
  label: (item: CreatureListItem) => string,
) {
  if (!grouping) return [{ key: 'all', label: null as string | null, items }]
  // Groups are merged by key, so unsorted input never repeats a letter or a type.
  const byKey = new Map<string, { key: string; label: string | null; items: CreatureListItem[] }>()
  for (const item of items) {
    const key =
      grouping === 'type'
        ? (item.type ?? '-')
        : /^\p{L}/u.test(searchKey(item.name))
          ? searchKey(item.name)[0]!.toLocaleUpperCase()
          : '#'
    const group = byKey.get(key)
    if (group) group.items.push(item)
    else byKey.set(key, { key, label: grouping === 'letter' ? key : label(item), items: [item] })
  }
  const groups = [...byKey.values()]
  return groups
}

/** Rows per spacer-backed chunk when a flat (searched) list has no letter or CR groups. */
const chunkSize = 40
/** Row height before any section was measured; measured sections refine it. */
const firstRowEstimate = () => 84

const NBSP = '\u00a0'
const whole = (part: ReactNode) => (typeof part === 'string' ? part.replaceAll(' ', NBSP) : part)

/** One line of facts between dots. The line breaks only before a dot, so a fact that does not fit
 * leaves whole, with its dot; an empty one leaves no dot. All stay in the text of the row. */
function DotLine({ className, parts }: { className: string; parts: ReactNode[] }) {
  return (
    <span className={`bst-dot-line ${className}`}>
      {parts.filter(Boolean).map((part, index) => (
        <Fragment key={index}>
          {index > 0 && ` ·${NBSP}`}
          {whole(part)}
        </Fragment>
      ))}
    </span>
  )
}

export function CreatureList({
  view = 'list',
  footer,
  items,
  grouping,
  selectedKey,
  followSelection,
  comparisonKeys,
  toggleComparison,
  select,
  emptyText,
  clear,
  favorites,
  reasons,
  clearLabel,
  order,
  setOrder,
}: {
  /** RYT-205: the order in force; the list's column headings set it. */
  order: BestiaryOrder
  setOrder: (order: BestiaryOrder) => void
  /** RYT-204: ruled rows, or picture cards in a grid under the same headings. */
  view?: BestiaryView
  /** RYT-204: the license lines, at the end of the scrolling list in the workspace. */
  footer?: ReactNode
  /** The campaign's own view says why a creature is in it, when that is not obvious. */
  reasons?: ReadonlyMap<string, CampaignReason>
  /** The label of the empty state's one action. */
  clearLabel: string
  /** A favourite creature carries a small bookmark at the end of its name. */
  favorites: ReadonlySet<string>
  items: CreatureListItem[]
  grouping: Grouping
  selectedKey: string | null
  /** Beside the stat block: moving with the arrow keys opens the creature the focus reaches. */
  followSelection: boolean
  comparisonKeys?: readonly string[]
  toggleComparison: (key: string) => void
  select: (key: string, target: HTMLElement) => void
  emptyText: string
  clear: () => void
}) {
  const { t } = useTranslation()
  // RYT-227: every creature says where it comes from, even when the campaign uses one pack.
  const originOf = (item: CreatureListItem) =>
    item.pack ?? (item.source === 'homebrew' && !item.version ? t('bestiary.origin.own') : '')
  const cards = view === 'cards'
  const listId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const groups = useMemo(() => {
    const grouped = groupsOf(items, grouping, (item) =>
      item.type === null ? t('bestiary.group.noType') : t(`bestiary.type.${item.type}`),
    )
    // RYT-117: a long flat result is cut into chunks, each its own windowed list.
    if (grouping !== null || items.length <= chunkSize) return grouped
    return Array.from({ length: Math.ceil(items.length / chunkSize) }, (_, index) => ({
      key: `chunk-${index}`,
      label: null as string | null,
      items: items.slice(index * chunkSize, (index + 1) * chunkSize),
    }))
  }, [items, grouping, t])
  const groupOf = useMemo(() => {
    const map = new Map<string, string>()
    for (const group of groups) for (const item of group.items) map.set(item.key, group.key)
    return map
  }, [groups])
  // Groups that stay mounted off screen: the open creature's, plus a jump or keyboard target's.
  // Only the latest jump or keyboard target stays mounted; the one before it is released.
  const [pinned, setPinned] = useState<string | null>(null)
  const pin = (key: string | undefined) => {
    if (key) setPinned(key)
  }
  // A new set of results starts at its top, not at the scroll offset of the list it replaced.
  const signature = `${grouping}|${items.length}|${items[0]?.key}`
  const shownSignature = useRef(signature)
  useEffect(() => {
    if (shownSignature.current === signature) return
    shownSignature.current = signature
    if (listRef.current) showTopOf(listRef.current)
  }, [signature])
  const [rowEstimate, setRowEstimate] = useState(firstRowEstimate)
  const job = useRef<{ key: string; focus: boolean } | null>(null)
  // A row that was not mounted yet (deep link, End key) is focused or scrolled to once it is.
  useEffect(() => {
    const todo = job.current
    if (!todo) return
    const row = listRef.current?.querySelector<HTMLElement>(
      `[data-row-key="${CSS.escape(todo.key)}"]`,
    )
    if (!row) return
    job.current = null
    if (todo.focus) row.querySelector<HTMLElement>('.bst-row-main')?.focus()
    else centreUntilSettled(row)
  })
  // The open creature's row is scrolled into view when it was reached by a link.
  const scrolledTo = useRef<string | null>(null)
  useEffect(() => {
    if (!selectedKey || scrolledTo.current === selectedKey || !groupOf.has(selectedKey)) return
    scrolledTo.current = selectedKey
    job.current = { key: selectedKey, focus: false }
  }, [selectedKey, groupOf])
  const countLine = (
    <p className="bst-count-line" role="status" aria-live="polite">
      {t('bestiary.count', { count: items.length })}
    </p>
  )
  if (items.length === 0)
    return (
      <div className="bst-empty">
        {countLine}
        <span className="bst-detail-empty-icon" aria-hidden="true">
          <Search size={22} />
        </span>
        <Text fw={600}>{emptyText}</Text>
        <Button variant="light" onClick={clear}>
          {clearLabel}
        </Button>
        {footer}
      </div>
    )
  const goTo = (key: string) => {
    const row = listRef.current?.querySelector<HTMLElement>(
      `[data-row-key="${CSS.escape(key)}"] .bst-row-main`,
    )
    if (row) row.focus()
    else {
      job.current = { key, focus: true }
      pin(groupOf.get(key))
    }
  }
  // Arrow keys move between rows across groups (from a row or its picture); Home and End jump to
  // the ends. They follow the data, so a row that is not mounted yet is reached too.
  // In the cards the left and right arrows step one card and up and down one row of the grid.
  const keys = [
    'ArrowDown',
    'ArrowUp',
    'Home',
    'End',
    ...(cards ? ['ArrowLeft', 'ArrowRight'] : []),
  ]
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!keys.includes(event.key)) return
    const active = document.activeElement
    if (!active?.matches('.bst-row-main, .combat-token-open')) return
    const current = active.closest('[data-row-key]')?.getAttribute('data-row-key')
    const at = items.findIndex((item) => item.key === current)
    if (at < 0) return
    event.preventDefault()
    // In the cards, up and down go to the card above or below in the same column, also across a
    // group heading; a row that is not mounted yet is reached by its place in the data.
    if (cards && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const target = verticalCard(active as HTMLElement, event.key === 'ArrowDown')
      if (target) {
        target.focus()
        const key = target.closest('[data-row-key]')?.getAttribute('data-row-key')
        if (followSelection && key) select(key, target)
        return
      }
    }
    const grid = cards ? active.closest('ul') : null
    const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1
    const step =
      event.key === 'ArrowDown'
        ? columns
        : event.key === 'ArrowUp'
          ? -columns
          : event.key === 'ArrowRight'
            ? 1
            : -1
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : Math.max(0, Math.min(items.length - 1, at + step))
    goTo(items[next]!.key)
    if (followSelection && next !== at) select(items[next]!.key, active as HTMLElement)
  }
  const jumpTo = (index: number) => {
    pin(groups[index]?.key)
    const head = document.getElementById(`${listId}-${index}`)
    if (head) centreUntilSettled(head, 'start')
    head?.focus({ preventScroll: true })
  }
  const row = (item: CreatureListItem) => {
    const current = item.key === selectedKey
    const art = itemArt(item)
    if (cards)
      return (
        <li
          key={item.key}
          data-row-key={item.key}
          className="bst-card"
          data-current={current || undefined}
        >
          <button
            type="button"
            className="bst-row-main bst-card-main"
            aria-current={current ? 'true' : undefined}
            onClick={(event) => {
              scrolledTo.current = item.key
              select(item.key, event.currentTarget)
            }}
          >
            <CardArt item={item} art={art?.full ?? null} />
            <span className="bst-card-text">
              <span className="bst-row-name">
                {item.name}
                {favorites.has(item.key) && <FavouriteMark size={14} />}
              </span>
              <span className="bst-card-kind">
                {item.type ? t(`bestiary.type.${item.type}`) : ''}
              </span>
              {originOf(item) && (
                <span key="origin" className="bst-origin">
                  {originOf(item)}
                </span>
              )}
              <span className="bst-card-numbers tabular">
                <span>
                  <span className="bst-card-label">{t('bestiary.ac')}</span> {item.ac}
                </span>
                <span>
                  <span className="bst-card-label">{t('bestiary.hp')}</span> {item.hp}
                </span>
              </span>
            </span>
            {item.cr !== null && (
              <span className="bst-card-cr tabular">
                <span className="visually-hidden"> · </span>
                {t('bestiary.crShort', { cr: item.cr })}
              </span>
            )}
          </button>
          {comparisonKeys && (
            <BestiaryComparisonToggle
              item={item}
              keys={comparisonKeys}
              onToggle={toggleComparison}
            />
          )}
        </li>
      )
    const initiative = signed(item.initiative)
    return (
      <li
        key={item.key}
        data-row-key={item.key}
        className="bst-row"
        data-current={current || undefined}
      >
        <button
          type="button"
          className="bst-row-main"
          aria-current={current ? 'true' : undefined}
          onClick={(event) => {
            // A row the user picked is already in view: only a link scrolls the list to its row.
            scrolledTo.current = item.key
            select(item.key, event.currentTarget)
          }}
        >
          <CardArt
            item={item}
            art={art?.full ?? null}
            thumb={art?.thumb ?? null}
            className="bst-row-art"
          />
          <span className="bst-row-text">
            <span className="bst-row-name">
              {item.name}
              {favorites.has(item.key) && <FavouriteMark size={14} />}
            </span>
            {/* What does not fit gives way from the end: the size before where it comes from. */}
            <DotLine
              className="bst-row-meta"
              parts={[
                item.type && t(`bestiary.type.${item.type}`),
                originOf(item) && (
                  <span key="origin" className="bst-origin">
                    {originOf(item)}
                  </span>
                ),
                reasons?.get(item.key) === 'used' && t('bestiary.reason.used'),
                item.size.map((size) => t(`bestiary.size.${size}`)).join(' / '),
                item.legendary > 0 && t('bestiary.legendaryCount', { count: item.legendary }),
              ]}
            />
            {/* A narrow list (a phone, beside the stat block) puts the numbers under the name. */}
            <DotLine
              className="bst-row-numbers tabular"
              parts={[
                `${t('bestiary.sort.short.ac')} ${item.ac}`,
                `${t('bestiary.sort.short.hp')} ${item.hp}`,
                `${t('bestiary.sort.short.initiative')} ${initiative}`,
              ]}
            />
          </span>
          {/* A wide list sets the numbers in columns under the list's headings. */}
          <span className="bst-row-stats tabular">
            {(
              [
                ['ac', String(item.ac)],
                ['hp', String(item.hp)],
                ['initiative', initiative],
                ['cr', item.cr ?? '–'],
              ] as const
            ).map(([sort, value]) => (
              <span key={sort} className="bst-row-stat" data-sort={sort}>
                <span className="visually-hidden">{` · ${t(`bestiary.sort.short.${sort}`)} `}</span>
                {value}
              </span>
            ))}
          </span>
          {item.cr !== null && (
            <span className="bst-cr tabular">
              <span className="visually-hidden"> · </span>
              {t('bestiary.crShort', { cr: item.cr })}
            </span>
          )}
        </button>
        {comparisonKeys && (
          <BestiaryComparisonToggle item={item} keys={comparisonKeys} onToggle={toggleComparison} />
        )}
      </li>
    )
  }
  const windowed = (group: (typeof groups)[number], index: number, list: ReactNode) => (
    <Windowed
      estimate={group.items.length * rowEstimate}
      pinned={
        pinned === group.key || (selectedKey !== null && groupOf.get(selectedKey) === group.key)
      }
      initiallyMounted={index < 2}
      onMeasure={(height) => {
        if (group.items.length < 5) return
        const next = height / group.items.length
        setRowEstimate((prev) => (Math.abs(prev - next) < 2 ? prev : next))
      }}
    >
      {list}
    </Windowed>
  )
  return (
    <div className="bst-list" data-view={view} ref={listRef} onKeyDown={onKey}>
      <div className="bst-index-row">
        {countLine}
        {grouping !== null && groups.length > 1 && (
          <JumpIndex
            label={t('bestiary.jump')}
            items={groups.map((group) => group.label ?? group.key)}
            onJump={jumpTo}
          />
        )}
        {/* RYT-205: the column headings stay pinned with the count and the jump bar. */}
        {!cards && <ListHead order={order} setOrder={setOrder} />}
      </div>
      {groups.map((group, index) =>
        group.label === null ? (
          <div key={group.key}>
            {windowed(
              group,
              index,
              <ul
                className={cards ? 'bst-cards' : 'bst-items'}
                aria-label={
                  groups.length === 1
                    ? t('bestiary.listLabel')
                    : t('bestiary.range', {
                        from: index * chunkSize + 1,
                        to: index * chunkSize + group.items.length,
                        total: items.length,
                      })
                }
              >
                {group.items.map(row)}
              </ul>,
            )}
          </div>
        ) : (
          <div key={group.key} className="bst-group">
            <h3 className="bst-group-head" id={`${listId}-${index}`} tabIndex={-1}>
              <span>{group.label}</span>
              <span className="bst-group-count tabular">
                <span aria-hidden="true">{group.items.length}</span>
                <span className="visually-hidden">
                  {t('bestiary.group.size', { count: group.items.length })}
                </span>
              </span>
            </h3>
            {windowed(
              group,
              index,
              <ul
                className={cards ? 'bst-cards' : 'bst-items'}
                aria-labelledby={`${listId}-${index}`}
              >
                {group.items.map(row)}
              </ul>,
            )}
          </div>
        ),
      )}
      {footer}
    </div>
  )
}

/**
 * RYT-205: the headings over a wide list: Name over the names, and AC, HP, Initiative and CR over
 * their columns. A heading sorts by its column; pressed again it reverses the order.
 */
function ListHead({
  order,
  setOrder,
}: {
  order: BestiaryOrder
  setOrder: (order: BestiaryOrder) => void
}) {
  const { t } = useTranslation()
  const heading = (sort: CreatureSort) => {
    const on = order.sort === sort
    const short = t(`bestiary.sort.short.${sort}`)
    const column = t(`bestiary.sort.${sort}`).toLocaleLowerCase()
    const direction = t(directionKey(sort, order.descending)).toLocaleLowerCase()
    return (
      <button
        type="button"
        className="bst-head-cell"
        data-sort={sort}
        data-on={on || undefined}
        // The name starts with the heading's own text (WCAG 2.5.3): "CA: ordenar por clase…".
        aria-label={
          on
            ? t('bestiary.sort.columnActive', { short, column, direction })
            : t('bestiary.sort.column', { short, column })
        }
        onClick={() => setOrder({ sort, descending: on ? !order.descending : false })}
      >
        {short}
        {on &&
          createElement(directionIcon(sort, order.descending), { size: 15, 'aria-hidden': true })}
      </button>
    )
  }
  return (
    <div className="bst-list-head">
      {heading('name')}
      <span className="bst-list-head-stats">
        {heading('ac')}
        {heading('hp')}
        {heading('initiative')}
        {heading('cr')}
      </span>
    </div>
  )
}

/**
 * RYT-204: a card's picture: the campaign's or the pack's image, else the bundled painting, else the
 * creature type's glyph on the token colour. Decorative: the name is printed beside or under it.
 * RYT-205: a list row shows it too, from the small painting unless the screen is sharp.
 */
function CardArt({
  item,
  art,
  thumb = null,
  className = 'bst-card-art',
}: {
  item: CreatureListItem
  art: string | null
  thumb?: string | null
  className?: string
}) {
  const { state } = useAuth()
  const path = item.imagePath ?? item.packPath ?? null
  const url = useQuery(combatImageQuery(state.user?.id ?? 'anonymous', 'creature', path))
  const picture = usePicture(url.data, !path || !url.isPending ? art : null)
  const Glyph = item.type ? typeGlyphs[item.type] : null
  const bundled = Boolean(thumb) && picture.src === art
  return (
    <span className={className} data-side={item.side ?? 'enemy'} aria-hidden="true">
      {picture.src ? (
        <img
          src={bundled ? thumb! : picture.src}
          srcSet={bundled ? `${thumb} 128w, ${art} 720w` : undefined}
          sizes={bundled ? '76px' : undefined}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={picture.onError}
        />
      ) : Glyph ? (
        <Glyph className="bst-card-glyph" strokeWidth={1.75} />
      ) : null}
    </span>
  )
}

/** The mounted card in the next row up or down whose centre is nearest the current card's. */
function verticalCard(from: HTMLElement, down: boolean) {
  const list = from.closest('.bst-list')
  if (!list) return null
  const here = from.getBoundingClientRect()
  const centre = here.left + here.width / 2
  let best: { node: HTMLElement; row: number; gap: number } | null = null
  for (const node of list.querySelectorAll<HTMLElement>('.bst-card-main')) {
    const box = node.getBoundingClientRect()
    const row = down ? box.top - here.top : here.top - box.top
    if (row <= 1) continue
    const gap = Math.abs(box.left + box.width / 2 - centre)
    if (!best || row < best.row - 1 || (Math.abs(row - best.row) <= 1 && gap < best.gap))
      best = { node, row, gap }
  }
  return best?.node ?? null
}
