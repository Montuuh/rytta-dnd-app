import { hrefOf } from '@/shared/lib/app-path'
import { normalizeJoinCode } from './join-code'

/** RYT-245: the in-app route that confirms a code (`/unirse/K7M2QX`). */
export const joinRoute = (code: string) => `/unirse/${encodeURIComponent(normalizeJoinCode(code))}`

/**
 * The shareable address of a table code: origin, deploy base and the Spanish path `unirse`.
 * It carries the code only, never a campaign id: opening it asks the server to preview the table.
 */
export function joinLink(
  code: string,
  origin: string = window.location.origin,
  base: string = import.meta.env.BASE_URL,
): string {
  return new URL(hrefOf(joinRoute(code), base), origin).href
}
