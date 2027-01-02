import { z } from 'zod'
import { attunementMark, revealMark, type InventoryEvent } from './item'
import { ledgerRows, type LedgerRow } from './starting-kit'

/** RYT-292 (B1): the ledger by days, by what one looks for, and with the changes of equipment together. */
export const ledgerPage = 40
/** The last row of a page: the next one starts after it. */
export type LedgerCursor = { at: string; id: string }
export const ledgerFilters = ['all', 'moves', 'used', 'worn'] as const
export type LedgerFilter = (typeof ledgerFilters)[number]
export const filterKinds: Record<Exclude<LedgerFilter, 'all'>, InventoryEvent['kind'][]> = {
  moves: [
    'grant',
    'remove',
    'undo',
    'purchase',
    'sale',
    'revert',
    'trade_in',
    'trade_out',
    'merge',
  ],
  used: ['use'],
  worn: ['equip', 'unequip'],
}

export type WornRow = {
  type: 'worn'
  actorId: string | null
  /** Newest first, as the ledger. */
  events: InventoryEvent[]
}
export type DayRow = LedgerRow | WornRow
export type LedgerDay = { day: string; rows: DayRow[] }

/** Changes of equipment by the same hand with less than this between them are one change. */
const togetherMs = 10 * 60 * 1000
const isWearing = (event: InventoryEvent) =>
  (event.kind === 'equip' || event.kind === 'unequip') &&
  attunementMark(event) === null &&
  revealMark(event) === null
const timeOf = (row: DayRow) =>
  Date.parse(row.type === 'event' ? row.event.created_at : row.events[0]!.created_at)

/** The day of a moment where the reader is, as `YYYY-MM-DD`. */
export function dayOf(moment: number) {
  const date = new Date(moment)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')
}

export function ledgerDays(events: readonly InventoryEvent[]): LedgerDay[] {
  const rows: DayRow[] = []
  for (const row of ledgerRows(events)) {
    const last = rows.at(-1)
    if (row.type !== 'event' || !isWearing(row.event)) {
      rows.push(row)
      continue
    }
    const oldest = last?.type === 'worn' ? last.events.at(-1)! : null
    if (
      last?.type === 'worn' &&
      oldest &&
      last.actorId === row.event.actor_id &&
      Date.parse(oldest.created_at) - Date.parse(row.event.created_at) <= togetherMs &&
      dayOf(Date.parse(oldest.created_at)) === dayOf(Date.parse(row.event.created_at))
    )
      last.events.push(row.event)
    else rows.push({ type: 'worn', actorId: row.event.actor_id, events: [row.event] })
  }
  const days: LedgerDay[] = []
  for (const row of rows) {
    const day = dayOf(timeOf(row))
    const last = days.at(-1)
    if (last?.day === day) last.rows.push(row)
    else days.push({ day, rows: [row] })
  }
  return days
}

/** What a run of changes left on and put away: what goes on and off again in between is not said. */
export function wornOutcome(row: WornRow) {
  const last = new Map<string, 'equip' | 'unequip'>()
  const count = new Map<string, number>()
  for (const event of row.events) {
    const definition = String(event.after_value.definition_id ?? '')
    if (!definition) continue
    count.set(definition, (count.get(definition) ?? 0) + (event.kind === 'equip' ? 1 : -1))
    if (!last.has(definition)) last.set(definition, event.kind as 'equip' | 'unequip')
  }
  const of = (kind: 'equip' | 'unequip') =>
    [...last]
      .filter(([id, final]) => final === kind && (count.get(id) !== 0 || row.events.length <= 2))
      .map(([id]) => id)
  return { on: of('equip'), off: of('unequip') }
}

/** What an order of the shops says that its ledger row does not: the price and the shop. */
export const pricedOrderSchema = z.object({
  id: z.uuid(),
  closed_at: z.string().nullable(),
  shop: z.object({ name: z.string() }),
  lines: z.array(
    z.object({
      definition_id: z.uuid(),
      unit_price: z.coerce.number(),
      final_price: z.coerce.number().nullable(),
    }),
  ),
})
export type PricedOrder = z.infer<typeof pricedOrderSchema>

/** The order and its rows in the ledger are written in one transaction, at the same moment. */
export function priceOf(event: InventoryEvent, orders: readonly PricedOrder[]) {
  if (event.kind !== 'purchase' && event.kind !== 'sale') return null
  const at = Date.parse(event.created_at)
  const definition = event.after_value.definition_id
  for (const order of orders) {
    if (!order.closed_at || Date.parse(order.closed_at) !== at) continue
    const line = order.lines.find((one) => one.definition_id === definition)
    if (line)
      return {
        shop: order.shop.name,
        gold: (line.final_price ?? line.unit_price) * Math.abs(event.quantity_delta),
      }
  }
  return null
}
