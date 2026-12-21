/**
 * The order of a fight as the whole table sees it: a shared screen inside the campaign's frame.
 * Nothing addressed to one reader shows there (a Player's news, the search and what the DM hides).
 */
export const isTableDisplay = (pathname: string) => /\/combat\/[^/]+\/table\/?$/.test(pathname)
