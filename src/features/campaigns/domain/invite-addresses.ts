import { inviteEmailSchema } from './campaign'

/** RYT-245 (I8 A): how many addresses one email invitation round takes. */
export const MAX_INVITE_ADDRESSES = 10

export type InviteAddresses =
  | { ok: true; addresses: string[] }
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'invalid'; invalid: string[] }
  | { ok: false; reason: 'too-many'; count: number }

/**
 * Reads what the DM typed or pasted: addresses separated by commas, semicolons, spaces or new
 * lines, lower-cased and without repeats, in the order given. Every entry must be an address, so
 * a typo is named instead of dropped; malformed entries come first, then the count.
 */
export function parseInviteAddresses(text: string): InviteAddresses {
  const entries = text
    .split(/[\s,;]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0)
  const unique = [...new Set(entries)]
  if (unique.length === 0) return { ok: false, reason: 'empty' }
  const invalid = unique.filter((entry) => !inviteEmailSchema.safeParse(entry).success)
  if (invalid.length > 0) return { ok: false, reason: 'invalid', invalid }
  if (unique.length > MAX_INVITE_ADDRESSES)
    return { ok: false, reason: 'too-many', count: unique.length }
  return { ok: true, addresses: unique }
}
