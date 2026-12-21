import { z } from 'zod'
import type { InventoryEvent } from './item'

/**
 * RYT-247: a character's starting kit as the Bitácora and the DM's undo see it. The kit's grants
 * and equips carry its id (`kit_id`), and so do the events of its undo, so the ledger reads them
 * as one "Equipo inicial" line instead of a dozen grants.
 */
const returned = z.object({ definition_id: z.uuid(), qty: z.number().int().min(1) })
export const kitUndoSchema = z.object({
  kit_id: z.uuid(),
  items_back: z.array(returned).max(80),
  items_gone: z.array(returned).max(80),
  gold_back: z.number().min(0),
  gold_short: z.number().min(0),
})
export type KitUndo = z.output<typeof kitUndoSchema>

/**
 * A character's starting kit as the server sees it (`starting_kit_status`, owner or DM): whether
 * one was given or undone, whether this account may claim one now or why not, and whether it may
 * undo it. The screens offer only what this says, never a guess from the ledger or the purse.
 */
export const kitBlocks = ['history', 'limit', 'undone', 'no-kit', 'incomplete', 'archived'] as const
export const kitStatusSchema = z.object({
  status: z.enum(['none', 'granted', 'undone']),
  kit_id: z.uuid().nullable(),
  granted_at: z.string().nullable(),
  gold: z.number().min(0).nullable(),
  can_claim: z.boolean(),
  blocked: z.enum(kitBlocks).nullable(),
  can_undo: z.boolean(),
})
export type KitStatus = z.output<typeof kitStatusSchema>

/** Why undoing a kit was refused. */
export type KitUndoError = 'undone' | 'forbidden' | 'unavailable'
export const kitUndoError = (message: string): KitUndoError =>
  message.includes('Already undone') || message.includes('Invalid request')
    ? 'undone'
    : message.includes('Forbidden')
      ? 'forbidden'
      : 'unavailable'

export type LedgerRow =
  | { type: 'event'; event: InventoryEvent }
  | {
      type: 'kit'
      kitId: string
      /** `grant`: what the kit gave; `undo`: what its undo took back. */
      phase: 'grant' | 'undo'
      events: InventoryEvent[]
      /** Units given or taken back. */
      units: number
      /** The grant was undone (its undo is in the ledger, or every grant is marked). */
      undone: boolean
    }

const phaseOf = (event: InventoryEvent) =>
  event.kind === 'grant' || event.kind === 'equip' ? 'grant' : 'undo'

/** The ledger's rows, newest first: each kit's events fold into one row per phase, where its
 * newest event sits. Other events stay one row each. */
export function ledgerRows(events: readonly InventoryEvent[]): LedgerRow[] {
  const rows: LedgerRow[] = []
  const kits = new Map<string, Extract<LedgerRow, { type: 'kit' }>>()
  for (const event of events) {
    if (!event.kit_id) {
      rows.push({ type: 'event', event })
      continue
    }
    const phase = phaseOf(event)
    const key = `${event.kit_id}:${phase}`
    let row = kits.get(key)
    if (!row) {
      row = { type: 'kit', kitId: event.kit_id, phase, events: [], units: 0, undone: false }
      kits.set(key, row)
      rows.push(row)
    }
    row.events.push(event)
    if (event.kind === 'grant' || event.kind === 'undo') row.units += Math.abs(event.quantity_delta)
  }
  for (const row of kits.values()) {
    if (row.phase !== 'grant') continue
    const grants = row.events.filter((event) => event.kind === 'grant')
    row.undone =
      kits.has(`${row.kitId}:undo`) || (grants.length > 0 && grants.every((e) => !!e.undone_by))
  }
  return rows
}

/** Units of a kit given in the events at hand; null when none of its grants are among them. */
export function kitUnits(events: readonly InventoryEvent[], kitId: string) {
  const grants = events.filter((event) => event.kit_id === kitId && event.kind === 'grant')
  return grants.length ? grants.reduce((sum, event) => sum + event.quantity_delta, 0) : null
}
