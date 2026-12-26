/**
 * RYT-264 (ADR 079): the addresses a notice may open. The server makes them, and the worker and the
 * page each check them again before anything moves. The build writes these functions into the worker
 * as text (scripts/lib/push-worker.mts), so each one stands alone: no import, no shared constant.
 */

/** The route of a notice, or `/` for anything that is not one of the four screens a notice opens. */
export function appPath(path: unknown): string {
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
  const known = new RegExp(
    `^/campaign/${uuid}(?:/(?:party|combat|tabletop|inventory(?:\\?(?:character=${uuid}|view=stash))?))?$`,
  )
  return typeof path === 'string' && known.test(path) ? path : '/'
}

/**
 * Whether the page already is where the notice would take it, so that nothing moves. A fight and a
 * map have a page of their own under the section, and an address ending in `/*` takes in all of its
 * pages; the rest are one page.
 */
export function staysOn(pathname: string, stay: unknown): boolean {
  if (!Array.isArray(stay)) return false
  const here = pathname.replace(/\/+$/, '')
  return stay.some((route) => {
    if (typeof route !== 'string') return false
    const root = route.replace(/\/\*$/, '')
    const under = root !== route || /\/(?:combat|tabletop)$/.test(root)
    return here === root || (under && here.startsWith(`${root}/`))
  })
}
