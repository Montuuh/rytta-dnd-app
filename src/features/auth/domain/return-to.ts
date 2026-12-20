/** J1-17: the page a visitor was on when they tapped "Continue with Google", restored after the callback. */
const returnKey = 'rytta-return-to'
/** RYT-245: a table link outlives the tab, for the confirmation email opened somewhere else. */
const joinKey = 'rytta-join-return'
const joinMaxAgeMs = 24 * 60 * 60 * 1000
/** In-app routes only (RYT-186: paths under the base): a leading slash, no scheme, no `//`. */
const safeRoute = /^\/(?!\/)[\w\-./?=&%~]{0,300}$/
/** The join routes: `/unirse` and `/unirse/<code>`. */
const joinRoute = /^\/unirse(?:\/|$)/

export function rememberReturnTo(route: string) {
  try {
    if (route.length > 1 && safeRoute.test(route)) sessionStorage.setItem(returnKey, route)
    else sessionStorage.removeItem(returnKey)
  } catch {
    /* The visitor then lands on the home screen. */
  }
}

/**
 * RYT-245: keeps a `/unirse` route for 24 hours in localStorage, which every tab shares, so a
 * sign-up confirmation link opened in a new tab still returns to the table. Any other route is
 * ignored: only join links are worth surviving a closed tab.
 */
export function rememberJoinReturn(route: string, now: number = Date.now()) {
  try {
    if (safeRoute.test(route) && joinRoute.test(route))
      localStorage.setItem(joinKey, JSON.stringify({ route, at: now }))
  } catch {
    /* Without storage the visitor lands on the home screen. */
  }
}

function takeJoinReturn(now: number): string | null {
  try {
    const raw = localStorage.getItem(joinKey)
    localStorage.removeItem(joinKey)
    if (!raw) return null
    const saved: unknown = JSON.parse(raw)
    if (typeof saved !== 'object' || saved === null) return null
    const { route, at } = saved as { route?: unknown; at?: unknown }
    if (typeof route !== 'string' || typeof at !== 'number') return null
    if (now - at < 0 || now - at > joinMaxAgeMs) return null
    return safeRoute.test(route) && joinRoute.test(route) ? route : null
  } catch {
    return null
  }
}

/**
 * The remembered route, once; nothing when it is missing or not a plain in-app route. The tab's
 * own route wins; the durable join route is the fallback and is cleared either way.
 */
export function takeReturnTo(now: number = Date.now()): string | null {
  let route: string | null = null
  try {
    route = sessionStorage.getItem(returnKey)
    sessionStorage.removeItem(returnKey)
  } catch {
    route = null
  }
  const durable = takeJoinReturn(now)
  if (route && safeRoute.test(route)) return route
  return durable
}
