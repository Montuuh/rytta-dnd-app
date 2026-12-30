/**
 * Session-only state that belongs to the signed-in account (a roll kept in memory, say) registers a
 * callback here; the auth provider calls `identityChanged` when the account changes or signs out,
 * the same moments the query cache is cleared, so nothing leaks to the next person on a device.
 */
const listeners = new Set<() => void>()
let current: string | null | undefined

/** Who is signed in: null for nobody, undefined until the session is first known. */
export const currentIdentity = () => current

/** Registers a callback that runs when the signed-in account changes. Returns its unregister. */
export const onIdentityChange = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Called with the signed-in user id (null when signed out, undefined while it is being asked); runs
 * the callbacks on a change. */
export const identityChanged = (userId: string | null | undefined) => {
  if (userId === undefined || current === userId) return
  // Learning that nobody is signed in changes nothing for anybody.
  const first = current === undefined && userId === null
  current = userId
  if (!first) for (const listener of listeners) listener()
}
