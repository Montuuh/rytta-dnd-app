import { hrefOf } from '@/shared/lib/app-path'

/** RYT-245 (I2 A): the chromeless table display of one campaign's invitation. */
export const tableDisplayPath = (campaignId: string) => `/campaign/${campaignId}/invite-table`

/** "27 de diciembre": the day a table code stops working, in the reader's language. */
export const expiryDate = (iso: string, language: string) =>
  new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long' }).format(new Date(iso))

/**
 * The address a Player types when the QR does not scan (`rytta.app/unirse`): host and path of
 * the join page without the scheme, which nobody says aloud.
 */
export function joinAddress(
  origin: string = window.location.origin,
  base: string = import.meta.env.BASE_URL,
): string {
  const url = new URL(hrefOf('/unirse', base), origin)
  return `${url.host}${url.pathname}`.replace(/\/$/, '')
}

/** The initial a request or a member shows in place of a portrait. */
export const initialOf = (name: string) => [...name.trim()][0]?.toUpperCase() ?? '?'
