/**
 * What the app keeps on this device for whoever is signed in: unsent live notes and their
 * pictures, local chapter and summary drafts, and a session's close half written. Signing out on a
 * shared device takes it all away; an expired session keeps it, so nothing typed offline is lost
 * before it is sent.
 */
const localPrefixes = [
  'rytta:live-notes:',
  'rytta.book.draft.',
  'rytta.book.summary.',
  'rytta.session.close.',
]
const databases = ['rytta-live-notes']

function ourKeys() {
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
  return keys.filter((key) => localPrefixes.some((prefix) => key.startsWith(prefix)))
}

/** Whether something typed on this device has not reached the server yet. */
export function unsentDeviceData() {
  try {
    return ourKeys().length > 0
  } catch {
    return false
  }
}

export function forgetDeviceData() {
  try {
    for (const key of ourKeys()) localStorage.removeItem(key)
  } catch {
    // A blocked storage holds nothing of ours.
  }
  try {
    for (const name of databases) indexedDB.deleteDatabase(name)
  } catch {
    // No IndexedDB on this device.
  }
}
