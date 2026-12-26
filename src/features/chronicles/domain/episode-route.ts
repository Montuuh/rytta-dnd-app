import type { CoverEntry } from './cover'
import { places, type CoverTab, type Place } from './shelf'

/**
 * RYT-258: the addresses of an episode's summary, under `/campaign/:id/chronicles/`. A chapter's id
 * names the page, not its episode: two chapters may tell one episode, and a chapter may have none.
 *
 *   episode/:chapterId        read one summary (`EpisodePage`)
 *   episode/:chapterId/write  write it (`EpisodeWrite`, the editor)
 *   episode/new/write?e=3     write one that nobody has told; without `e`, the next episode
 */
export const chroniclesPath = (campaignId: string) => `/campaign/${campaignId}/chronicles`

export const episodePath = (campaignId: string, chapterId: string) =>
  `${chroniclesPath(campaignId)}/episode/${chapterId}`

export const writeEpisodePath = (
  campaignId: string,
  target: { chapterId: string } | { episode: number | null },
) =>
  'chapterId' in target
    ? `${episodePath(campaignId, target.chapterId)}/write`
    : `${chroniclesPath(campaignId)}/episode/new/write${target.episode === null ? '' : `?e=${target.episode}`}`

/** Where one of the places opens; `add` starts what the steps and "+" promise there. */
export const placePath = (campaignId: string, place: Place, add = false) =>
  `${chroniclesPath(campaignId)}/${place}${add ? (addQuery[place] ?? '') : ''}`
const addQuery: Partial<Record<Place, string>> = { cast: '?new=1', album: '?add=1' }

/** Where a knot of the thread goes; the old recap is read in place. */
export function entryPath(campaignId: string, entry: CoverEntry): string | null {
  if (entry.kind === 'recap') return null
  if (entry.kind === 'untold') return writeEpisodePath(campaignId, { episode: entry.episode })
  return entry.written
    ? `${placePath(campaignId, 'book')}?c=${entry.id}`
    : episodePath(campaignId, entry.id)
}

/** Which frame an address of Crónicas takes: the cover, one of its places, or an episode's page. */
export function chroniclesAt(pathname: string): CoverTab | 'episode' {
  const at = /\/chronicles\/([^/?]+)/.exec(pathname)?.[1]
  if (at === 'episode') return 'episode'
  return places.find((place) => place === at) ?? 'cover'
}

export type WriteTarget = { chapterId: string } | { episode: number | null }

/** What the editor's address asks for, from its `:chapterId` and its query. */
export function writeTarget(chapterId: string | undefined, search: string): WriteTarget {
  if (chapterId && chapterId !== 'new') return { chapterId }
  const episode = Number(new URLSearchParams(search).get('e'))
  return { episode: Number.isInteger(episode) && episode >= 1 && episode <= 999 ? episode : null }
}
