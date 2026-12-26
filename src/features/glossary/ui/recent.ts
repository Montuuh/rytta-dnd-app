/** Recently opened entries: a per-device convenience only (storage may be blocked). */
const prefix = 'rytta-glossary-recent:'
/** Before RYT-257 one list was shared by every account of the device. */
const sharedKey = 'rytta-glossary-recent'
const limit = 8

const keyFor = (userId: string | undefined) => `${prefix}${userId ?? 'guest'}`

export function readRecent(userId: string | undefined): string[] {
  try {
    window.localStorage.removeItem(sharedKey)
    const value: unknown = JSON.parse(window.localStorage.getItem(keyFor(userId)) ?? '[]')
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === 'string').slice(0, limit)
      : []
  } catch {
    return []
  }
}
export function writeRecent(userId: string | undefined, list: string[]) {
  try {
    window.localStorage.setItem(keyFor(userId), JSON.stringify(list.slice(0, limit)))
  } catch {
    // Blocked storage: keep the list in memory only.
  }
}
export const pushRecent = (list: string[], id: string) =>
  [id, ...list.filter((item) => item !== id)].slice(0, limit)

/** Removes the lists of every account on this device, or of every account but `keep`. */
export function forgetGlossaryRecents(keep?: string) {
  try {
    const storage = window.localStorage
    storage.removeItem(sharedKey)
    for (let at = storage.length - 1; at >= 0; at -= 1) {
      const key = storage.key(at)
      if (key?.startsWith(prefix) && (!keep || key !== keyFor(keep))) storage.removeItem(key)
    }
  } catch {
    // Nothing to remove when storage is unavailable.
  }
}
