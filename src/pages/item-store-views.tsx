import { useMemo, type KeyboardEvent } from 'react'
import { UnstyledButton } from '@mantine/core'
import { BookmarkCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  ItemNote,
  ItemThing,
  LyingThing,
  useItemText,
  type ItemDefinition,
  type StoreOrder,
  type StoreSort,
} from '@/features/inventory'
import { LedgerFrame, LedgerHead } from '@/shared/ui/ledger-frame'
import { RarityMark } from '@/shared/ui/rarity-mark'
import { Windowed } from '@/shared/ui/windowed'
import '@/shared/ui/rows.css'
import '@/shared/ui/wood.css'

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

/** An item used as a template says so beside its name. */
function TemplateMark() {
  const { t } = useTranslation()
  return (
    <span className="store-template-mark" title={t('items.template.mark')}>
      <BookmarkCheck size={14} aria-hidden="true" />
      <span className="visually-hidden"> · {t('items.template.mark')}</span>
    </span>
  )
}

/** List: a ruled row of about 60px per item, the price at the end (RYT-027). */
export function StoreList(props: ViewProps) {
  const { t } = useTranslation()
  const text = useItemText()
  const chunks = useChunks(props.items)
  return (
    <div
      className="rows store-lists"
      onKeyDown={(event) => arrowKeys(event, props.items, props.onMove)}
    >
      {chunks.map((chunk, index) => (
        <Windowed
          key={chunk[0]!.id}
          estimate={chunk.length * rowEstimate}
          initiallyMounted={index < 2}
        >
          <ul className="store-list" aria-label={t('catalogue.title')}>
            {chunk.map((item) => (
              <li key={item.id} className="rows-line store-row">
                <UnstyledButton className="rows-press store-row-main" {...openProps(item, props)}>
                  <span className="rows-face">
                    <ItemThing item={item} size={44} />
                  </span>
                  <span className="rows-words">
                    <span className="rows-name store-row-name user-copy">
                      {text.nameOf(item)}
                      {item.is_template && <TemplateMark />}
                    </span>
                    <ItemNote
                      rarity={item.rarity}
                      parts={[t(`inventory.category.${item.category}`), text.weight(item)]}
                    />
                  </span>
                  <span
                    className="rows-value store-value"
                    data-empty={item.value_gp === null || undefined}
                  >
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
 * Table: one row per item in columns that line up, every heading a sort button; pressing the heading
 * in force reverses it. The name cell holds the item's button, and on a phone it stays while the rest
 * slides.
 */
export function StoreTable({
  order,
  onOrder,
  ...props
}: ViewProps & { order: StoreOrder; onOrder: (order: StoreOrder) => void }) {
  const { t } = useTranslation()
  const text = useItemText()
  return (
    <LedgerFrame
      label={t('catalogue.title')}
      className="store-table"
      onKeyDown={(event) => arrowKeys(event, props.items, props.onMove)}
    >
      <table className="ledger">
        <caption className="visually-hidden">{t('catalogue.title')}</caption>
        <thead>
          <tr>
            {columns.map((column) => {
              const current = order.sort === column.sort
              return (
                <LedgerHead
                  key={column.sort}
                  numeric={column.numeric}
                  className={column.sort === 'category' ? 'store-col-category' : undefined}
                  sorted={current ? (order.descending ? 'descending' : 'ascending') : null}
                  onSort={() =>
                    onOrder({
                      sort: column.sort,
                      descending: current ? !order.descending : false,
                    })
                  }
                >
                  {t(column.label as 'store.sortName')}
                </LedgerHead>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {props.items.map((item) => (
            <tr key={item.id} data-current={props.openId === item.id || undefined}>
              <td className="ledger-name">
                <UnstyledButton className="store-cell-name" {...openProps(item, props)}>
                  <ItemThing item={item} size={44} />
                  <span className="store-cell-text user-copy">
                    {text.nameOf(item)}
                    {item.is_template && <TemplateMark />}
                  </span>
                </UnstyledButton>
              </td>
              <td className="store-col-category">{t(`inventory.category.${item.category}`)}</td>
              <td>
                <RarityMark rarity={item.rarity} />
              </td>
              <td className="ledger-num">{text.weight(item) ?? '—'}</td>
              <td className={item.value_gp === null ? 'ledger-num' : 'ledger-num ledger-strong'}>
                {item.value_gp === null ? '—' : text.price(item)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </LedgerFrame>
  )
}

/** Cards: the things on the shelves of the store, large, each with its price under its name. */
export function StoreCards(props: ViewProps) {
  const { t } = useTranslation()
  const text = useItemText()
  const chunks = useChunks(props.items)
  return (
    <div
      className="store-cards wood"
      onKeyDown={(event) => arrowKeys(event, props.items, props.onMove, true)}
    >
      {chunks.map((chunk, index) => (
        <Windowed
          key={chunk[0]!.id}
          estimate={Math.ceil(chunk.length / 4) * 230}
          initiallyMounted={index < 2}
        >
          <ul className="lying-grid store-card-grid" aria-label={t('catalogue.title')}>
            {chunk.map((item) => (
              <li key={item.id} className="store-card">
                <UnstyledButton className="lying store-card-main" {...openProps(item, props)}>
                  <LyingThing item={item} name={text.nameOf(item)} />
                  {item.is_template && (
                    <span className="visually-hidden"> · {t('items.template.mark')}</span>
                  )}
                  <span className="store-card-foot">
                    <span className="store-card-kind">
                      {t(`inventory.category.${item.category}`)}
                    </span>
                    <span className="store-value" data-empty={item.value_gp === null || undefined}>
                      {text.price(item)}
                    </span>
                    {text.weight(item) && <span>{text.weight(item)}</span>}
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
