import { markSchema, type PushMark } from '../domain/device'

/**
 * What this browser remembers about its notices. Without a mark nothing asks the server anything.
 * It is not in `device-data.ts` on purpose: that list is of unsent work, and signing out warns of it.
 */
const prefix = 'rytta.push:'
/** Left behind by a mark that goes: this account has had notices here. It outlives a sign-out. */
const hadPrefix = 'rytta.push.had:'
/** Set while a subscription may exist that no device of the server answers for. */
const looseKey = 'rytta.push.loose'

function attempt<T>(action: () => T, otherwise: T): T {
  try {
    return action()
  } catch {
    // Blocked storage: notices still work, and are asked for again at the next opening.
    return otherwise
  }
}
const marked = () =>
  attempt(
    () =>
      Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '').filter(
        (key) => key.startsWith(prefix),
      ),
    [],
  )

function unmark(key: string) {
  if (localStorage.getItem(key) === null) return
  localStorage.setItem(hadPrefix + key.slice(prefix.length), '1')
  localStorage.removeItem(key)
}

export const deviceShelf = {
  read: (user: string): PushMark | null =>
    attempt(() => {
      const parsed = markSchema.safeParse(JSON.parse(localStorage.getItem(prefix + user) ?? 'null'))
      return parsed.success ? parsed.data : null
    }, null),
  write: ({ id, switches }: PushMark, user: string) =>
    attempt(() => localStorage.setItem(prefix + user, JSON.stringify({ id, switches })), undefined),
  clear: (user: string) => attempt(() => unmark(prefix + user), undefined),
  /** Whether this account has had a notice on here, now or before. Unknown counts as yes. */
  had: (user: string): boolean =>
    attempt(
      () =>
        localStorage.getItem(prefix + user) !== null ||
        localStorage.getItem(hadPrefix + user) !== null,
      true,
    ),
  /** Marks of anybody but `user`; of everybody without one. */
  others: (user?: string) => marked().filter((key) => key !== prefix + user).length > 0,
  clearOthers: (user?: string) =>
    attempt(() => {
      for (const key of marked()) if (key !== prefix + user) unmark(key)
    }, undefined),
  loose: () => attempt(() => localStorage.getItem(looseKey) === '1', false),
  setLoose: (loose: boolean) =>
    attempt(
      () => (loose ? localStorage.setItem(looseKey, '1') : localStorage.removeItem(looseKey)),
      undefined,
    ),
}
export type DeviceShelf = typeof deviceShelf
