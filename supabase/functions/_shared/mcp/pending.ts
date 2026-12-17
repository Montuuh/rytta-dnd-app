// RYT-234 (ADR 067, decision 5): a sensitive change never runs from the model alone. The tool
// records it as a pending change with what will change, and the member approves or rejects it in
// Rytta, which runs the same RPC as the app with the member's own session.
import type { ToolContext } from './catalog.ts'

export interface ChangeLine {
  /** What changes, in the member's words: "Gold of Vakkrak", "Potion of Healing". */
  label: string
  before?: string | number | null
  after?: string | number | null
}

export interface Summary {
  /** One line: "Buy 2 Potion of Healing at the Apothecary". */
  title: string
  lines: ChangeLine[]
  /** True when Players will see the result. */
  visible_to_players?: boolean
  note?: string
}

/** Records the change and tells the model where it waits. */
export async function queue(
  context: ToolContext,
  kind: string,
  summary: Summary,
  call: Record<string, unknown>,
) {
  const pending = (await context.db.rpc('mcp_queue', {
    target_action: context.action,
    kind,
    summary,
    call,
  })) as { id: string; expires_at: string }
  return {
    pending_change: pending.id,
    status: 'waiting_for_approval',
    expires_at: pending.expires_at,
    summary,
    tell_the_member:
      'This change waits for your approval in Rytta: open the campaign and approve or reject it there. Nothing has changed yet.',
  }
}
