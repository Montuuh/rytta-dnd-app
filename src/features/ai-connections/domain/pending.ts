import { z } from 'zod'

/**
 * RYT-234 to RYT-236 (ADR 067, D5): a change a member's own AI asked for that waits for that
 * member's approval in Rytta. `preview` is what the database computed from the exact call that will
 * run; `summary` is the AI's own description and is only ever shown quoted, as the AI's words.
 */
export const pendingKinds = [
  'use_item',
  'checkout',
  'invite_trade',
  'add_combatants',
  'save_quest',
  'save_person',
  'save_thread',
  'live_note',
  'glossary_entry',
  'apply_hp',
  'set_condition',
  'give_gold',
  'charge_gold',
  'undo_gold',
  'save_shop',
  'save_listing',
  'market_event',
  'party_level',
  'set_vitals',
  'set_resources',
  'grant_item',
  'remove_item',
  'resolve_proposal',
  'archive_item',
  'reveal_quest',
  'reveal_person',
  'delete_encounter',
  'delete_quest',
  'delete_glossary',
  'item_picture',
  'creature_picture',
] as const
export type PendingKind = (typeof pendingKinds)[number]

export const isPendingKind = (kind: string): kind is PendingKind =>
  (pendingKinds as readonly string[]).includes(kind)

const field = z.object({ label: z.string().max(400), value: z.string().max(40000) })

export const previewSchema = z.object({
  visible_to_players: z.boolean(),
  incomplete: z.boolean().optional(),
  fields: z.array(field).max(400),
})
export type Preview = z.infer<typeof previewSchema>

export const pendingStatuses = ['pending', 'approved', 'rejected', 'failed', 'expired'] as const

export const pendingSchema = z.object({
  id: z.uuid(),
  campaign_id: z.uuid(),
  campaign_name: z.string().nullable(),
  client_name: z.string().nullable(),
  kind: z.string(),
  summary: z
    .object({ title: z.string().max(400).optional() })
    .loose()
    .nullable()
    .catch(null),
  preview: previewSchema.nullable().catch(null),
  status: z.enum(pendingStatuses),
  error: z.string().nullable(),
  created_at: z.string(),
  expires_at: z.string(),
  decided_at: z.string().nullable(),
})
export type Pending = z.infer<typeof pendingSchema>

/** The waiting ones first (oldest first, as they were asked), then the decided ones. */
export function waitingFirst(list: Pending[]): { waiting: Pending[]; decided: Pending[] } {
  const waiting = list
    .filter((p) => p.status === 'pending')
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
  const decided = list
    .filter((p) => p.status !== 'pending')
    .sort((a, b) => (b.decided_at ?? b.expires_at).localeCompare(a.decided_at ?? a.expires_at))
  return { waiting, decided }
}

/** The AI's own title for a change, trimmed, or nothing. */
export const aiWords = (pending: Pending) => pending.summary?.title?.trim().slice(0, 200) || null

export type DecideErrorCode = 'gone' | 'forbidden' | 'unavailable'

export function decideError(message: string): DecideErrorCode {
  if (/Pending change unavailable/i.test(message)) return 'gone'
  if (/Forbidden|permission denied/i.test(message)) return 'forbidden'
  return 'unavailable'
}
