import { isTableDisplay } from '@/shared/lib/table-display'
import type { MyShow } from './shows'

/**
 * Where the Player is. `away`: a page of no campaign (library, admin, joining, legal). `shared`: a
 * screen the whole table looks at, where a note for one must not appear.
 */
export type Place = { campaign: string } | 'hub' | 'away' | 'shared'

export function placeOf(pathname: string): Place {
  if (/^\/campaign\/[^/]+\/(?:tabletop|invite)-table(?:\/|$)/.test(pathname)) return 'shared'
  if (isTableDisplay(pathname)) return 'shared'
  const campaign = /^\/campaign\/([^/]+)/.exec(pathname)?.[1]
  if (campaign) return { campaign }
  return pathname === '/' || pathname === '' ? 'hub' : 'away'
}

const newestFirst = (a: MyShow, b: MyShow) => Date.parse(b.shown_at) - Date.parse(a.shown_at)

/**
 * The newest one that nobody closed on this device nor on another. `elsewhere` is for the campaigns
 * that are not on screen; from the hub, any opens.
 */
export function nextShow(
  shows: readonly MyShow[],
  closedHere: ReadonlySet<string>,
  here: Place,
): { show: MyShow; elsewhere: boolean } | null {
  if (here === 'shared') return null
  const show = shows.filter(({ id, closed }) => !closed && !closedHere.has(id)).sort(newestFirst)[0]
  if (!show) return null
  const elsewhere = here !== 'hub' && (here === 'away' || here.campaign !== show.campaign_id)
  return { show, elsewhere }
}

/** The campaigns where something came or went between two answers; opening or closing it is neither. */
export function changedCampaigns(before: readonly MyShow[], now: readonly MyShow[]): string[] {
  const other = (from: readonly MyShow[], to: readonly MyShow[]) => {
    const known = new Set(to.map(({ id }) => id))
    return from.filter(({ id }) => !known.has(id)).map((show) => show.campaign_id)
  }
  return [...new Set([...other(before, now), ...other(now, before)])]
}
