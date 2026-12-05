/** The gold of a distribution (RYT-211): an amount for each recipient, who gets it, and why. */
export type LootGoldDraft = { amount: number | null; recipients: string[]; reason: string }

export const emptyLootGold = (recipients: string[] = []): LootGoldDraft => ({
  amount: null,
  recipients,
  reason: '',
})

/** Ready to send: an amount and at least one recipient. */
export const lootGoldReady = (gold: LootGoldDraft | null) =>
  gold !== null && (gold.amount ?? 0) > 0 && gold.recipients.length > 0
