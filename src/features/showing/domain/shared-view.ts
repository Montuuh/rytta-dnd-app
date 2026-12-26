import type { StripView } from './words'

/** RYT-266: the screens of a fight are also what a tablet in the middle of the table looks at. */
export const tableLooks = (pathname: string): boolean =>
  /^\/campaign\/[^/]+\/combat(?:\/|$)/.test(pathname)

/** On a Player's own device there: what is for only some does not open by itself, it waits in a line. */
export const tableMayLook = (pathname: string, forAll: boolean): boolean =>
  !forAll && tableLooks(pathname)

/**
 * What the DM's strip says by itself. On a screen the table looks at, that something is being shown and
 * nothing else, the same whatever it is, for whom and how many: a difference would tell the table that
 * others have something they do not. The rest waits behind "Ver".
 */
export const stripSays = (
  pathname: string,
  view: Exclude<StripView, { kind: 'none' }>,
): Exclude<StripView, { kind: 'none' }> | { kind: 'something' } =>
  tableLooks(pathname) ? { kind: 'something' } : view
