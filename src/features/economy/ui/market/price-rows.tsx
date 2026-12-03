import { useId, useState } from 'react'
import { Button } from '@mantine/core'
import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { KeptRow, PriceRow } from '../../domain/market'
import type { Snapshot } from '../../domain/snapshot'
import { formatGold } from '../format'

const FIRST = 5

type Names = Pick<Snapshot, 'definitions' | 'shops'>
type Line = {
  id: string
  shopId: string
  definitionId: string
  price: string
  note?: string
}

/** Rows grouped under one subheading per shop (in the order the shops first appear). */
function Groups({
  lines,
  snapshot,
  label,
  alwaysShop = false,
}: {
  lines: Line[]
  snapshot: Names
  label: string
  /** Name the shop even when every row is in one shop. */
  alwaysShop?: boolean
}) {
  const names = new Map(snapshot.definitions.map((d) => [d.id, d.name]))
  const shops = new Map(snapshot.shops.map((s) => [s.id, s.name]))
  const groups = new Map<string, Line[]>()
  for (const line of lines) groups.set(line.shopId, [...(groups.get(line.shopId) ?? []), line])
  const row = (line: Line) => (
    <li key={line.id} className="mk-row">
      <span className="mk-row-what">
        <span className="mk-row-item user-copy">{names.get(line.definitionId) ?? '—'}</span>
        {line.note && <span className="mk-row-note">{line.note}</span>}
      </span>
      <span className="mk-row-price tabular">{line.price}</span>
    </li>
  )
  if (groups.size <= 1 && !alwaysShop)
    return (
      <ul className="mk-rows" aria-label={label}>
        {lines.map(row)}
      </ul>
    )
  return (
    <div className="mk-groups" role="group" aria-label={label}>
      {[...groups].map(([shopId, rows]) => (
        <section key={shopId} className="mk-group">
          <h4 className="mk-row-shop user-copy">{shops.get(shopId) ?? '—'}</h4>
          <ul className="mk-rows">{rows.map(row)}</ul>
        </section>
      ))}
    </div>
  )
}

/**
 * The prices an event changes (or gives back), before to after, as ruled rows with the two prices
 * in tabular figures. Under more than one shop the rows sit under that shop's subheading. The first
 * rows show; the rest open with one control, so a long list never pushes the action out of reach.
 */
export function PriceRows({
  rows,
  snapshot,
  label,
}: {
  rows: PriceRow[]
  snapshot: Names
  label: string
}) {
  const { t, i18n } = useTranslation()
  const [all, setAll] = useState(false)
  const listId = useId()
  if (rows.length === 0) return null
  const shown = all ? rows : rows.slice(0, FIRST)
  const lines = shown.map((row) => ({
    id: row.listingId,
    shopId: row.shopId,
    definitionId: row.definitionId,
    price: t('market.preview.change', {
      before: formatGold(row.before, i18n.language),
      after: formatGold(row.after, i18n.language),
    }),
    note: row.stacked ? t('market.preview.stackedRow') : undefined,
  }))
  return (
    <div className="mk-rows-wrap" id={listId}>
      <Groups lines={lines} snapshot={snapshot} label={label} />
      {rows.length > FIRST && (
        <Button
          variant="subtle"
          color="gray"
          className="mk-more"
          aria-expanded={all}
          aria-controls={listId}
          rightSection={<ChevronDown size={16} aria-hidden="true" className="mk-chevron" />}
          onClick={() => setAll((open) => !open)}
        >
          {all
            ? t('market.preview.less')
            : t('market.preview.more', { count: rows.length - FIRST })}
        </Button>
      )}
    </div>
  )
}

/** The listings that stay as the DM priced them: the item and its current price. */
export function KeptRows({
  rows,
  snapshot,
  label,
}: {
  rows: KeptRow[]
  snapshot: Names
  label: string
}) {
  const { t, i18n } = useTranslation()
  if (rows.length === 0) return null
  const lines = rows.map((row) => ({
    id: row.listingId,
    shopId: row.shopId,
    definitionId: row.definitionId,
    price: t('economy.gp', { value: formatGold(row.price, i18n.language) }),
  }))
  return (
    <div className="mk-rows-wrap">
      <Groups lines={lines} snapshot={snapshot} label={label} alwaysShop />
    </div>
  )
}
