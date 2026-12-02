import { useMemo, type KeyboardEvent } from 'react'
import { UnstyledButton } from '@mantine/core'
import { ArrowDown, ArrowUp, BookmarkCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  ItemIcon,
  useItemText,
  type ItemDefinition,
  type StoreOrder,
  type StoreSort,
} from '@/features/inventory'
import { Windowed } from '@/shared/ui/windowed'

/** Rows mounted together; chunks far from the screen are replaced by a spacer (RYT-117). */
const chunkSize = 24
const rowEstimate = 62

export type ViewProps = {
  items: ItemDefinition[]
  /** The item open in the pane or sheet, marked as current. */
  openId: string | null
  /** True when the item opens in the pane beside the list rather than in a sheet. */
  pane: boolean
  onOpen: (item: ItemDefinition, from: HTMLElement) => void
  /** Arrow keys moved focus to another item: the open pane follows it. */
  onMove: (item: ItemDefinition, to: HTMLElement) => void
}

function useChunks(items: ItemDefinition[]) {
  return useMemo(() => {
    const out: ItemDefinition[][] = []
    for (let at = 0; at < items.length; at += chunkSize) out.push(items.slice(at, at + chunkSize))
    return out
  }, [items])
}

/**
 * ↑ and ↓ (and ← → between cards) move between the items of a view, as in a list box, so the
 * open item can follow without reaching for the mouse.
 */
function arrowKeys(
  event: KeyboardEvent<HTMLElement>,
  items: ItemDefinition[],
  onMove: (item: ItemDefinition, to: HTMLElement) => void,
  sideways = false,
) {
  const forward = event.key === 'ArrowDown' || (sideways && event.key === 'ArrowRight')
  const back = event.key === 'ArrowUp' || (sideways && event.key === 'ArrowLeft')
  if (!forward && !back) return
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-item-id]'))
  const at = buttons.indexOf(document.activeElement as HTMLElement)
  if (at < 0) return
  const next = buttons[at + (forward ? 1 : -1)]
  if (!next) return
  event.preventDefault()
  next.focus()
  next.scrollIntoView({ block: 'nearest' })
  const item = items.find((entry) => entry.id === next.dataset.itemId)
  if (item) onMove(item, next)
}

const openProps = (item: ItemDefinition, props: ViewProps) => ({
  'data-item-id': item.id,
  'aria-current': props.openId === item.id ? ('true' as const) : undefined,
  'aria-haspopup': props.pane ? undefined : ('dialog' as const),
  'aria-controls': props.pane && props.openId === item.id ? 'store-pane' : undefined,
  onClick: (event: React.MouseEvent<HTMLElement>) => props.onOpen(item, event.currentTarget),
})

/** List: one 60px row per item, the price at the end (RYT-027). */
export function StoreList(props: ViewProps) {
  const { t } = useTranslation()
  const text = useItemText()
  const chunks = useChunks(props.items)
  return (
    <div className="store-lists" onKeyDown={(event) => arrowKeys(event, props.items, props.onMove)}>
      {chunks.map((chunk, index) => (
        <Windowed
          key={chunk[0]!.id}
          estimate={chunk.length * rowEstimate}
          initiallyMounted={index < 2}
        >
          <ul className="store-list" aria-label={t('catalogue.title')}>
            {chunk.map((item) => (
              <li key={item.id} className="store-row">
                <UnstyledButton className="store-row-main" {...openProps(item, props)}>
                  <ItemIcon
                    icon={item.icon}
                    imagePath={item.image_path}
                    category={item.category}
                    basicKey={item.basic_key}
                    size={40}
                    frame={`store-glyph rarity-${item.rarity}`}
                  />
                  <span className="store-row-body">
                    <span className="store-row-name user-copy">
                      {text.nameOf(item)}
                      {item.is_template && (
                        <span className="store-template-mark" title={t('items.template.mark')}>
                          <BookmarkCheck size={14} aria-hidden="true" />
                          <span className="visually-hidden"> · {t('items.template.mark')}</span>
                        </span>
                      )}
                    </span>
                    <span className="store-row-meta">
                      <span className="store-meta-part">
                        {t(`inventory.category.${item.category}`)}
                      </span>
                      <span className="store-meta-part">
                        {t(`inventory.rarity.${item.rarity}`)}
                      </span>
                      {text.weight(item) && (
                        <span className="store-meta-part">{text.weight(item)}</span>
                      )}
                    </span>
                  </span>
                  <span className="store-value" data-empty={item.value_gp === null || undefined}>
                    {text.price(item)}
                  </span>
                </UnstyledButton>
              </li>
            ))}
          </ul>
        </Windowed>
      ))}
    </div>
  )
}

const columns: { sort: StoreSort; label: string; numeric?: boolean }[] = [
  { sort: 'name', label: 'store.sortName' },
  { sort: 'category', label: 'store.sortCategory' },
  { sort: 'rarity', label: 'store.sortRarity' },
  { sort: 'weight', label: 'store.sortWeight', numeric: true },
  { sort: 'value', label: 'store.sortValue', numeric: true },
]

/**
 * Table (tablet and wider): one row per item in columns that line up, every heading a sort
 * button; pressing the heading in force reverses it. The name cell holds the item's button.
 */
export function StoreTable({
  order,
  onOrder,
  ...props
}: ViewProps & { order: StoreOrder; onOrder: (order: StoreOrder) => void }) {
  const { t } = useTranslation()
  const text = useItemText()
  return (
    <div
      className="store-table-wrap"
      onKeyDown={(event) => arrowKeys(event, props.items, props.onMove)}
    >
      <table className="store-table">
        <caption className="visually-hidden">{t('catalogue.title')}</caption>
        <thead>
          <tr>
            {columns.map((column) => {
              const current = order.sort === column.sort
              const Arrow = order.descending ? ArrowUp : ArrowDown
              return (
                <th
                  key={column.sort}
                  scope="col"
                  className={
                    column.numeric
                      ? 'store-num'
                      : column.sort === 'category'
                        ? 'store-col-category'
                        : undefined
                  }
                  aria-sort={current ? (order.descending ? 'descending' : 'ascending') : undefined}
                >
                  <UnstyledButton
                    className="store-th"
                    data-current={current || undefined}
                    onClick={() =>
                      onOrder({
                        sort: column.sort,
                        descending: current ? !order.descending : false,
                      })
                    }
                  >
                    {t(column.label as 'store.sortName')}
                    {current && <Arrow size={14} aria-hidden="true" />}
                  </UnstyledButton>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {props.items.map((item) => (
            <tr key={item.id} data-current={props.openId === item.id || undefined}>
              <td>
                <UnstyledButton className="store-cell-name" {...openProps(item, props)}>
                  <ItemIcon
                    icon={item.icon}
                    imagePath={item.image_path}
                    category={item.category}
                    basicKey={item.basic_key}
                    size={28}
                    frame={`store-glyph store-glyph-small rarity-${item.rarity}`}
                  />
                  <span className="store-cell-text user-copy">
                    {text.nameOf(item)}
                    {item.is_template && (
                      <span className="store-template-mark" title={t('items.template.mark')}>
                        <BookmarkCheck size={14} aria-hidden="true" />
                        <span className="visually-hidden"> · {t('items.template.mark')}</span>
                      </span>
                    )}
                  </span>
                </UnstyledButton>
              </td>
              <td className="store-col-category">{t(`inventory.category.${item.category}`)}</td>
              <td className={`store-rarity rarity-${item.rarity}`}>
                {t(`inventory.rarity.${item.rarity}`)}
              </td>
              <td className="store-num">{text.weight(item) ?? '—'}</td>
              <td className="store-num" data-empty={item.value_gp === null || undefined}>
                {item.value_gp === null ? '—' : text.price(item)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Cards: the picture (or its category's painting) large, the rarity as the card's top edge. */
export function StoreCards(props: ViewProps) {
  const { t } = useTranslation()
  const text = useItemText()
  const chunks = useChunks(props.items)
  return (
    <div
      className="store-cards"
      onKeyDown={(event) => arrowKeys(event, props.items, props.onMove, true)}
    >
      {chunks.map((chunk, index) => (
        <Windowed
          key={chunk[0]!.id}
          estimate={Math.ceil(chunk.length / 4) * 260}
          initiallyMounted={index < 2}
        >
          <ul className="store-card-grid" aria-label={t('catalogue.title')}>
            {chunk.map((item) => (
              <li key={item.id} className={`store-card rarity-${item.rarity}`}>
                <UnstyledButton className="store-card-main" {...openProps(item, props)}>
                  <span className="store-card-art" aria-hidden="true">
                    <ItemIcon
                      icon={item.icon}
                      imagePath={item.image_path}
                      category={item.category}
                      basicKey={item.basic_key}
                      size={112}
                    />
                  </span>
                  <span className="store-card-body">
                    <span className="store-card-name user-copy">
                      {text.nameOf(item)}
                      {item.is_template && (
                        <span className="visually-hidden"> · {t('items.template.mark')}</span>
                      )}
                    </span>
                    <span className="store-card-kind">
                      {t(`inventory.category.${item.category}`)} ·{' '}
                      {t(`inventory.rarity.${item.rarity}`)}
                    </span>
                    <span className="store-card-foot">
                      <span>{text.weight(item) ?? ''}</span>
                      <span
                        className="store-value"
                        data-empty={item.value_gp === null || undefined}
                      >
                        {text.price(item)}
                      </span>
                    </span>
                  </span>
                </UnstyledButton>
              </li>
            ))}
          </ul>
        </Windowed>
      ))}
    </div>
  )
}
