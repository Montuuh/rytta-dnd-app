/**
 * What the app keeps on this device for whoever is signed in: unsent live notes and their
 * pictures, local chapter and summary drafts, a session's close half written, what the DM was
 * writing to show, what their paper has not saved and the loot in their cart. Signing out on a shared
 * device takes it all away; an expired session keeps it, so nothing typed offline is lost before it is sent.
 */
const localPrefixes = [
  'rytta:live-notes:',
  'rytta.book.draft.',
  'rytta.book.summary.',
  'rytta.session.close.',
  'rytta.show.draft.',
  'rytta.cheat.note.',
  'rytta.loot.',
]
/** Goes with the rest, but nobody typed it: signing out does not ask about it. */
const quietPrefixes = ['rytta.show.marks.', 'rytta.failures']
const databases = ['rytta-live-notes']

/**
 * What a full or blocked storage did not take. It lasts as long as the app is open: enough for a
 * change of screen, not for a closed tab, so whoever wrote it is told it is not kept.
 */
const unkept = new Map<string, string>()

export function readDevice(key: string): string | null {
  const waiting = unkept.get(key)
  if (waiting !== undefined) return waiting
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Answers whether the device keeps it, a closed tab included. */
export function writeDevice(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
    unkept.delete(key)
    return true
  } catch {
    unkept.set(key, value)
    return false
  }
}

export function clearDevice(key: string) {
  unkept.delete(key)
  try {
    localStorage.removeItem(key)
  } catch {
    // A blocked storage holds nothing of ours.
  }
}

function ourKeys(prefixes: readonly string[]) {
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
  return keys.filter((key) => prefixes.some((prefix) => key.startsWith(prefix)))
}

/** Whether something typed on this device has not reached the server yet. */
export function unsentDeviceData() {
  if (unkept.size > 0) return true
  try {
    return ourKeys(localPrefixes).length > 0
  } catch {
    return false
  }
}

export function forgetDeviceData() {
  unkept.clear()
  try {
    for (const key of ourKeys([...localPrefixes, ...quietPrefixes])) localStorage.removeItem(key)
  } catch {
    // A blocked storage holds nothing of ours.
  }
  try {
    for (const name of databases) indexedDB.deleteDatabase(name)
  } catch {
    // No IndexedDB on this device.
  }
}
