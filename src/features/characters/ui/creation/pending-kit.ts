import { useCallback, useSyncExternalStore } from 'react'
import { z } from 'zod'
import { useAuth } from '@/features/auth'
import { kitOptionIds } from '../../domain/starting-kit'
import { kitSides, type KitClaimChoice } from '../../domain/kit-review'

/**
 * RYT-247: a starting kit the sheet still has to ask for. Creating saves the sheet first and then
 * claims the kit; when the claim does not get through, the choice and its request id stay here
 * (per account, campaign and character) so the sheet can ask again with the same id: if the first
 * claim did reach the server, the retry gets its answer instead of a second kit. A null choice
 * means the kits could not be read while creating: the sheet previews them and uses the defaults.
 * Kept in this browser only; the server stays the judge of whether a kit is still due.
 */
export type PendingKit = { choice: KitClaimChoice | null; requestId: string }

const option = z.enum(kitOptionIds).nullable()
const picks = z.record(z.string().max(40), z.string().max(100))
const pendingSchema = z.object({
  requestId: z.uuid(),
  choice: z
    .object({
      class_option: option,
      background_option: option,
      picks: z.partialRecord(z.enum(kitSides), picks),
    })
    .nullable(),
})

const prefix = 'rytta-pending-kit'
const keyOf = (userId: string, campaignId: string, characterId: string) =>
  `${prefix}:${userId}:${campaignId}:${characterId}`
// Blocked storage keeps the entries for this visit only.
const memory = new Map<string, string>()
const listeners = new Set<() => void>()

function readRaw(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return memory.get(key) ?? null
  }
}
function writeRaw(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    if (value === null) memory.delete(key)
    else memory.set(key, value)
  }
  for (const listener of listeners) listener()
}

export function readPendingKit(userId: string, campaignId: string, characterId: string) {
  const raw = readRaw(keyOf(userId, campaignId, characterId))
  if (!raw) return null
  try {
    const parsed = pendingSchema.safeParse(JSON.parse(raw))
    return parsed.success ? (parsed.data as PendingKit) : null
  } catch {
    return null
  }
}
export function rememberPendingKit(
  userId: string,
  campaignId: string,
  characterId: string,
  pending: PendingKit,
) {
  writeRaw(keyOf(userId, campaignId, characterId), JSON.stringify(pending))
}
export function forgetPendingKit(userId: string, campaignId: string, characterId: string) {
  writeRaw(keyOf(userId, campaignId, characterId), null)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The kit this account still has to claim for a character, or null; `forget` drops it once the
 * claim got through or was refused for good. */
export function usePendingStartingKit(campaignId: string, characterId: string) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const raw = useSyncExternalStore(subscribe, () =>
    userId ? readRaw(keyOf(userId, campaignId, characterId)) : null,
  )
  const pending = raw && userId ? readPendingKit(userId, campaignId, characterId) : null
  const forget = useCallback(
    () => userId && forgetPendingKit(userId, campaignId, characterId),
    [userId, campaignId, characterId],
  )
  return { pending, forget }
}
