/**
 * RYT-266: the screens of a fight are also what a tablet in the middle of the table looks at. There,
 * something for only some is never on screen by itself: what it is and for whom wait behind "Ver".
 */
export const tableMayLook = (pathname: string, forAll: boolean): boolean =>
  !forAll && /^\/campaign\/[^/]+\/combat(?:\/|$)/.test(pathname)
