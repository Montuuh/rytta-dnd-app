import { searchKey } from '@/shared/lib/text-search'

/**
 * The last searches (owner decision S3): on this device, separate for each account and campaign.
 * Only the words typed are kept, never what was opened: a stored title could name something the DM
 * hides later. The DM in Player view neither reads nor writes them.
 */
const prefix = 'rytta-search:'
const keyFor = (userId: string, campaignId: string) => `${prefix}${userId}:${campaignId}`
const limit = 8
const longest = 80

export function readSearches(userId: string, campaignId: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(keyFor(userId, campaignId)) ?? '[]')
    return Array.isArray(value)
      ? value.filter((one): one is string => typeof one === 'string' && one !== '').slice(0, limit)
      : []
  } catch {
    return []
  }
}

/** Keeps what was typed once a result is chosen, newest first; returns the list as it stands. */
export function rememberSearch(userId: string, campaignId: string, query: string): string[] {
  const typed = query.trim().replace(/\s+/g, ' ').slice(0, longest)
  const key = searchKey(typed)
  const list = readSearches(userId, campaignId)
  if (!key) return list
  const next = [typed, ...list.filter((one) => searchKey(one) !== key)].slice(0, limit)
  try {
    localStorage.setItem(keyFor(userId, campaignId), JSON.stringify(next))
  } catch {
    // Without storage the search is simply not remembered next time.
  }
  return next
}

/** "Borrar": this account's searches in this campaign. */
export function clearSearches(userId: string, campaignId: string) {
  try {
    localStorage.removeItem(keyFor(userId, campaignId))
  } catch {
    // Nothing to remove when storage is unavailable.
  }
}

/** Removes the searches of every account on this device, or of every account but `keep`. */
export function forgetSearches(keep?: string) {
  try {
    for (let at = localStorage.length - 1; at >= 0; at -= 1) {
      const key = localStorage.key(at)
      if (key?.startsWith(prefix) && (!keep || !key.startsWith(`${prefix}${keep}:`)))
        localStorage.removeItem(key)
    }
  } catch {
    // Nothing to remove when storage is unavailable.
  }
}
