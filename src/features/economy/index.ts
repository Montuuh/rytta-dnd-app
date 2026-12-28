import { lazyPart } from '@/shared/lib/failed-parts'

export { economyScope, useTreasuryAlerts } from './api'
export { TreasuryRefresh } from './ui/treasury-refresh'
// The Treasury loads when the DM opens it from the command centre.
export const TreasuryPanel = lazyPart(() =>
  import('./ui/treasury-panel').then((module) => ({ default: module.TreasuryPanel })),
)
// RYT-210: the reward sheet loads when the DM asks "how much gold to give?".
export const RewardSheet = lazyPart(() =>
  import('./ui/reward/reward-sheet').then((module) => ({ default: module.RewardSheet })),
)
// RYT-209: the DM's price marks and fixes reach the shops, storeroom and Forge through a shared context.
export { CampaignTreasuryLayer } from './ui/fix/treasury-layer'
export { ItemReference } from './ui/fix/lazy-item-reference'
// RYT-211: gold sheets, the river, the movements and the promise slots load when a DM screen shows them.
export const ChargeGoldSheet = lazyPart(() =>
  import('./ui/gold/charge-sheet').then((module) => ({ default: module.ChargeGoldSheet })),
)
export const JournalSheet = lazyPart(() =>
  import('./ui/gold/journal-sheet').then((module) => ({ default: module.JournalSheet })),
)
export const GoldRiver = lazyPart(() =>
  import('./ui/gold/gold-river').then((module) => ({ default: module.GoldRiver })),
)
export const GoldMovements = lazyPart(() =>
  import('./ui/gold/gold-movements').then((module) => ({ default: module.GoldMovements })),
)
export const QuestPromises = lazyPart(() =>
  import('./ui/promises/promise-slots').then((module) => ({ default: module.QuestPromises })),
)
export const SessionPromises = lazyPart(() =>
  import('./ui/promises/promise-slots').then((module) => ({ default: module.SessionPromises })),
)
export const PromiseThis = lazyPart(() =>
  import('./ui/promises/promise-slots').then((module) => ({ default: module.PromiseThis })),
)
// RYT-273: the loot cart hands gold out, and offers the same way back.
export { useUndoNotice } from './ui/gold/use-undo-notice'
export { usePromises } from './gold-api'
export type { GivePrefill } from './domain/gold'
