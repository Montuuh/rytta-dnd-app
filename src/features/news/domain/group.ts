import type { NewsRow } from './news'

/** A heading of the tray (N9): rows of one table session, or of one local day without one. */
export type NewsGroup =
  | {
      key: string
      kind: 'session'
      sessionId: string
      episode: number | null
      openedAt: string
      rows: NewsRow[]
    }
  | { key: string; kind: 'day'; day: string; rows: NewsRow[] }

/** `YYYY-MM-DD` of an instant in a time zone (the device's when left out). */
export function localDay(at: string | number | Date, timeZone?: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(at))
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

const newestFirst = (a: NewsRow, b: NewsRow) =>
  Date.parse(b.updated_at) - Date.parse(a.updated_at) || b.id.localeCompare(a.id)

/**
 * Groups rows newest first: by session when the row was written during one, else by the local day
 * of its last update. Groups keep the order of their newest row; rows of several pages may come in
 * any order and duplicates (a row folded while paging) keep their newest copy.
 */
export function groupNews(rows: readonly NewsRow[], timeZone?: string): NewsGroup[] {
  const unique = new Map<string, NewsRow>()
  for (const row of rows) {
    const known = unique.get(row.id)
    if (!known || Date.parse(row.updated_at) > Date.parse(known.updated_at)) unique.set(row.id, row)
  }
  const groups = new Map<string, NewsGroup>()
  for (const row of [...unique.values()].sort(newestFirst)) {
    const key = row.session
      ? `session:${row.session.id}`
      : `day:${localDay(row.updated_at, timeZone)}`
    const group = groups.get(key)
    if (group) {
      group.rows.push(row)
      continue
    }
    groups.set(
      key,
      row.session
        ? {
            key,
            kind: 'session',
            sessionId: row.session.id,
            episode: row.session.episode,
            openedAt: row.session.opened_at,
            rows: [row],
          }
        : { key, kind: 'day', day: localDay(row.updated_at, timeZone), rows: [row] },
    )
  }
  return [...groups.values()]
}

/** Flat rows of every loaded page, newest first and without duplicates. */
export function flattenPages(pages: readonly { rows: readonly NewsRow[] }[]): NewsRow[] {
  return groupNews(pages.flatMap((page) => page.rows)).flatMap((group) => group.rows)
}

/** The newest `updated_at` among the rows shown: what opening the tray marks as seen. */
export function shownUntil(rows: readonly NewsRow[]): string | null {
  let latest: string | null = null
  for (const row of rows)
    if (latest === null || Date.parse(row.updated_at) > Date.parse(latest)) latest = row.updated_at
  return latest
}
