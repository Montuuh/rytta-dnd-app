import { shownUntil } from './group'
import type { NewsKind, NewsRow } from './news'
import type { NewsText } from './text'

/**
 * The short notice at the top (N3). Arrivals while a notice is up fold into it ("3 novedades");
 * the first look at a campaign only sets the starting point (what was already there belongs to
 * the bell and the loot card, not to a notice).
 */
export type NoticeState = {
  /** Newest `updated_at` already considered; null before the first look. */
  since: string | null
  /** Rows the notice on screen stands for. */
  arrivals: string[]
  open: boolean
}
export const initialNotice: NoticeState = { since: null, arrivals: [], open: false }

export type Notice = { kind: 'one'; row: NewsRow } | { kind: 'many'; count: number; text: NewsText }

/** Kinds that already raise their own toast in their feature: one notice, not two. */
export const kindsWithOwnToast: readonly NewsKind[] = ['trade_invited', 'item_revealed']

const later = (a: string, b: string) => Date.parse(a) > Date.parse(b)

export function foldArrivals(
  state: NoticeState,
  rows: readonly NewsRow[],
  options: {
    trayOpen: boolean
    quiet?: readonly NewsKind[]
    /** Told by a card at this moment: never by a notice too. */
    carded?: readonly string[]
  },
): { state: NoticeState; notice: Notice | null } {
  const newest = shownUntil(rows)
  if (state.since === null)
    return {
      state: { since: newest ?? new Date(0).toISOString(), arrivals: [], open: false },
      notice: null,
    }
  const start = state.since
  const since = newest && later(newest, start) ? newest : start
  if (options.trayOpen) return { state: { since, arrivals: [], open: false }, notice: null }
  const quiet = options.quiet ?? kindsWithOwnToast
  const byId = new Map(rows.map((row) => [row.id, row]))
  const fresh = rows.filter(
    (row) =>
      !row.seen &&
      !row.undone &&
      !quiet.includes(row.kind) &&
      !options.carded?.includes(row.id) &&
      later(row.updated_at, start),
  )
  // Rows seen on another device, or undone, leave the notice that stood for them.
  const kept = state.open
    ? state.arrivals.filter((id) => {
        const row = byId.get(id)
        return !row || (!row.seen && !row.undone)
      })
    : []
  const arrivals = [...new Set([...kept, ...fresh.map((row) => row.id)])]
  if (fresh.length === 0)
    return { state: { since, arrivals: kept, open: state.open && kept.length > 0 }, notice: null }
  const only = arrivals.length === 1 ? byId.get(arrivals[0]!) : undefined
  return {
    state: { since, arrivals, open: true },
    notice: only
      ? { kind: 'one', row: only }
      : {
          kind: 'many',
          count: arrivals.length,
          text: { key: 'news.notice.many', params: { count: arrivals.length } },
        },
  }
}

/** The notice closed (timeout, "Ver" or dismissed): the next arrival starts a new one. */
export const dismissNotice = (state: NoticeState): NoticeState => ({
  ...state,
  arrivals: [],
  open: false,
})

/** One Mantine notification id per campaign, so `update` folds into the notice on screen. */
export const newsNoticeId = (campaignId: string) => `news-${campaignId}`
