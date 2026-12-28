import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { z } from 'zod'
import { isLootRequest, type SentLoot } from '@/features/inventory'
import { clearDevice, readDevice, writeDevice } from '@/shared/lib/device-data'
import { cartSchema, emptyCart, isEmpty, type Cart } from '../domain/cart'

/** What was on the screen when a delivery left. */
const preparedSchema = z.object({
  cart: cartSchema,
  /** The name of the batch it is also saved as. */
  batch: z.string().nullable(),
  told: z.string(),
})
export type Prepared = z.infer<typeof preparedSchema>

const keptSchema = z.object({
  cart: cartSchema,
  // A delivery without an answer waits with its cart: after closing the tab it is still that one.
  // The request goes back as it was: it is checked again before it leaves.
  sent: z
    .object({
      request: z.custom<SentLoot<unknown>['request']>(
        (value) => typeof value === 'object' && value !== null && 'requestId' in value,
      ),
      screen: preparedSchema,
      at: z.number(),
    })
    .nullable(),
})
type Kept = z.infer<typeof keptSchema>
const nothing: Kept = { cart: emptyCart, sent: null }
/** The server forgets a request after thirty days: asked again later, it would be another delivery. */
const askAgainMs = 20 * 86_400_000

/** Under a prefix that signing out forgets, with a warning (`shared/lib/device-data.ts`). */
const keyOf = (userId: string, campaignId: string) => `rytta.loot.${userId}.${campaignId}`

// The last text read of each key and what it says: the same text is the same object.
const read = new Map<string, { raw: string | null; kept: Kept }>()
function load(key: string): Kept {
  const raw = readDevice(key)
  const known = read.get(key)
  if (known && known.raw === raw) return known.kept
  let kept = nothing
  try {
    if (raw) kept = keptSchema.safeParse(JSON.parse(raw)).data ?? nothing
    if (kept.sent && Date.now() - kept.sent.at > askAgainMs) kept = { ...kept, sent: null }
  } catch {
    // Damaged: it holds nothing of ours.
  }
  read.set(key, { raw, kept })
  return kept
}

const listeners = new Set<() => void>()
function save(key: string, next: Kept) {
  if (isEmpty(next.cart) && !next.sent) clearDevice(key)
  else writeDevice(key, JSON.stringify(next))
  listeners.forEach((listener) => listener())
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  // Another tab, or signing out in it.
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/** RYT-273 (R3): the DM's cart of a campaign, on this device until it is delivered or emptied. */
export function useCart(userId: string, campaignId: string) {
  const key = keyOf(userId, campaignId)
  const { cart } = useSyncExternalStore(
    subscribe,
    useCallback(() => load(key), [key]),
  )
  const update = useCallback(
    (change: (cart: Cart) => Cart) => save(key, { ...load(key), cart: change(load(key).cart) }),
    [key],
  )
  const unanswered = useMemo(
    () => ({
      read: () => {
        const { sent } = load(key)
        // Kept by a version that asked in another way: it cannot be sent, and would hold the cart for ever.
        if (sent && !isLootRequest(sent.request)) save(key, { ...load(key), sent: null })
        return load(key).sent
      },
      write: (sent: SentLoot<Prepared> | null) =>
        save(key, { ...load(key), sent: sent && { ...sent, at: Date.now() } }),
    }),
    [key],
  )
  return { cart, update, unanswered }
}
