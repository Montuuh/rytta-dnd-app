import { usePromises, type GivePrefill } from '@/features/economy'
import type { LootPerson } from '@/features/inventory'
import { shareOut, sumOfParts, type Cart, type GoldSource, type Writing } from '../domain/cart'

/** Who a total is shared between at first: whoever came, and the DM's own characters only if nobody else. */
const usual = (people: readonly LootPerson[]) => {
  const came = people.filter((person) => !person.away)
  const players = came.filter((person) => !person.spare)
  return (players.length > 0 ? players : came).map((person) => person.id)
}

const tie = ({ questId, encounterId, promiseId }: GivePrefill, cart: Cart) =>
  questId || encounterId || promiseId || !cart.pays
    ? {
        questId: questId ?? null,
        encounterId: encounterId ?? null,
        promiseId: promiseId ?? null,
      }
    : cart.pays

/** What the view starts from: the gold in the cart and, for "Dar oro" (O2), what the place knows. */
export function startWriting(
  source: GoldSource,
  cart: Cart,
  people: readonly LootPerson[],
  prefill?: GivePrefill,
): Writing {
  const asked = prefill?.characterIds?.filter((id) => people.some((person) => person.id === id))
  const among = asked?.length ? asked : usual(people)
  const total = prefill?.amount || null
  const base = total ? { ...cart[source] } : {}
  return {
    among,
    total,
    base,
    amounts: total ? sumOfParts(base, shareOut(total, among, source)) : { ...cart[source] },
    // Gold that joins what is there goes out for the reason and the promise the cart already had.
    reason: cart.reason || (prefill?.reason ?? (prefill?.promiseId ? null : '')),
    pays: cart.pays?.promiseId || !prefill ? cart.pays : tie(prefill, cart),
  }
}

/** The promise some gold pays, by its id; undefined while it is read. */
export function usePromise(campaignId: string, id: string | null) {
  const { data } = usePromises(campaignId, null, id !== null)
  return id === null ? null : data && (data.find((entry) => entry.id === id) ?? null)
}
