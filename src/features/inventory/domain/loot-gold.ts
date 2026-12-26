import type { Recipients } from './loot-lines'

/** The gold of a distribution (RYT-211): how much for each destination, who gets it, and why.
 * As with the things, nobody in particular is the group's stash. */
export type LootGoldDraft = { amount: number | null; recipients: Recipients; reason: string }

export const emptyLootGold = (recipients: Recipients): LootGoldDraft => ({
  amount: null,
  recipients,
  reason: '',
})

export const lootGoldReady = (gold: LootGoldDraft | null) => (gold?.amount ?? 0) > 0

/** What is sent: an amount for the stash, or a line for each person. */
export function lootGoldOf(gold: LootGoldDraft | null) {
  if (!gold?.amount) return null
  const { amount, recipients } = gold
  const reason = gold.reason.trim()
  return {
    ...(recipients?.length
      ? { lines: recipients.map((character_id) => ({ character_id, amount })) }
      : { stash: amount }),
    ...(reason ? { reason } : {}),
  }
}
