import type { NewsModule, NewsRow, NewsSummary } from './news'

/**
 * Optimistic counts while a mark travels. They may stay too high for a moment, never too low:
 * only rows the cache knows as unseen are taken off, and rows newer than what the tray showed
 * keep counting (they arrived during the opening and stay unseen, N7).
 */
const counts = (row: NewsRow) => !row.seen && !row.undone

export function afterMarkSeen(
  summary: NewsSummary,
  rows: readonly NewsRow[] | undefined,
  shownUntil: string,
): NewsSummary {
  if (!rows) return summary
  const until = Date.parse(shownUntil)
  const known = [...new Map(rows.map((row) => [row.id, row])).values()].filter(counts)
  const marked = known.filter((row) => Date.parse(row.updated_at) <= until).length
  const remaining = known.length - marked
  const unseen = Math.min(summary.unseen, Math.max(summary.unseen - marked, remaining))
  return { ...summary, unseen }
}

export const afterModuleSeen = (summary: NewsSummary, module: NewsModule): NewsSummary => ({
  ...summary,
  modules: summary.modules.filter((entry) => entry !== module),
})

export function afterCardShown(
  summary: NewsSummary,
  rows: readonly NewsRow[] | undefined,
  ids: readonly string[],
): NewsSummary {
  if (!rows) return summary
  const wanted = new Set(ids)
  const shown = [...new Map(rows.map((row) => [row.id, row])).values()].filter((row) =>
    wanted.has(row.id),
  )
  return {
    ...summary,
    cards: Math.max(0, summary.cards - shown.filter((row) => row.card_pending).length),
    unseen: Math.max(0, summary.unseen - shown.filter(counts).length),
  }
}

/** Rows of the list once the card closed: no longer waiting for a card, and seen. */
export const rowsAfterCardShown = (rows: readonly NewsRow[], ids: readonly string[]) => {
  const wanted = new Set(ids)
  return rows.map((row) => (wanted.has(row.id) ? { ...row, card_pending: false, seen: true } : row))
}

/** Applies a change to one campaign's entry of a summary list (the hub's or a campaign's). */
export const updateSummary = (
  list: readonly NewsSummary[],
  campaignId: string,
  change: (summary: NewsSummary) => NewsSummary,
) => list.map((entry) => (entry.campaign_id === campaignId ? change(entry) : entry))

/**
 * A summary read that started before a mark finished may carry the old count; while a campaign
 * is being marked its cached entry wins, and the read after the mark settles brings the truth.
 */
export function mergeWhileMarking(
  fetched: readonly NewsSummary[],
  cached: readonly NewsSummary[] | undefined,
  marking: ReadonlySet<string>,
): NewsSummary[] {
  if (!cached || marking.size === 0) return [...fetched]
  const kept = new Map(cached.map((entry) => [entry.campaign_id, entry]))
  return fetched.map((entry) =>
    marking.has(entry.campaign_id) ? (kept.get(entry.campaign_id) ?? entry) : entry,
  )
}
