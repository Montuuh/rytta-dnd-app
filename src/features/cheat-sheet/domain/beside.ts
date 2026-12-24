/** The fight and the map: the two screens that go on with the sheet at their side. */
export const standsBeside = (pathname: string) =>
  /^\/campaign\/[^/]+\/(?:combat|tabletop)\/[^/]+\/?$/.test(pathname)

/**
 * Whether a fight shows the order as the table sees it, which is also how it opens. Players may be
 * looking at that screen. A fight whose address does not say its view counts as shown.
 */
export const shownToTable = (pathname: string, search: string) =>
  /^\/campaign\/[^/]+\/combat\//.test(pathname) &&
  new URLSearchParams(search).get('view') !== 'console'

/**
 * Whether the window has the room of a tablet in the reader's own letters: with less, the sheet at
 * the side would leave no fight, and its four leaves at once would not be read.
 */
export const hasRoom = ({
  width,
  height,
  letter,
}: {
  width: number
  height: number
  letter: number
}) => width >= 48 * letter && height >= 30 * letter
