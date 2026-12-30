/**
 * RYT-276: the screen of an address without anything of the table: words the router knows, and `:id`
 * for the rest (a campaign, a character, a table code, an entry). A test holds the words to the router.
 */
const words = new Set([
  'admin',
  'campaign',
  'chronicles',
  'combat',
  'connect-ai',
  'consent',
  'create',
  'glossary',
  'inventory',
  'invite-table',
  'items',
  'library',
  'members',
  'next-session',
  'oauth',
  'party',
  'privacy',
  'quests',
  'roster',
  'session',
  'settings',
  'shops',
  'table',
  'tabletop',
  'tabletop-table',
  'terms',
  'unirse',
])
export const placeWords: ReadonlySet<string> = words
/** After these comes an id that may look like a word: a table code, an entry, a pack. */
const takesAnId = new Set(['campaign', 'unirse', 'glossary', 'library'])

export function placeOf(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean).slice(0, 8)
  return `/${parts
    .map((part, at) => (words.has(part) && !takesAnId.has(parts[at - 1] ?? '') ? part : ':id'))
    .join('/')}`
}

/** The campaign of an address, for the report's own field. */
export const campaignOf = (pathname: string): string | null =>
  /^\/campaign\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/|$)/.exec(pathname)?.[1] ?? null
