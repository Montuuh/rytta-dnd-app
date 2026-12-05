import { createContext, useContext, type ComponentType } from 'react'
import type { TableProposal } from './ai-tools-context'

/**
 * RYT-209 (ADR 064): what the DM's Treasury offers the screens that set prices, without those
 * features depending on the economy. The campaign's `CampaignTreasuryLayer` provides it only to
 * the campaign DM; every piece reads the shared snapshot itself and renders nothing when no
 * finding touches what it sits beside. Players, signed-out readers and the demo get no context.
 */
export type TreasuryTools = {
  campaignId: string
  /**
   * Beside a listing's price: the finding that touches it, in words with the reference. Always
   * renders `#listing-mark-<id>` (empty when nothing touches), so the row can name it with
   * `aria-describedby`. Plain text: it sits inside the row's toggle button.
   */
  ListingMark?: ComponentType<{ listingId: string }>
  /** In the open listing editor: the same finding, with the one-tap fix that clears it. */
  ListingFix?: ComponentType<{ listingId: string; onFixed?: () => void }>
  /** Under the resale slider: the resale at which buying here and selling back starts to pay. */
  ResaleHint?: ComponentType<{ shopId: string; value: number }>
  /** Under a modifier slider: whether the value on the slider, with the shop's resale, pays. */
  ModifierHint?: ComponentType<{ shopId: string; characterId: string; percent: number }>
  /** Under a Forge proposal: what it breaks in the charter, before the DM accepts it. */
  ProposalCheck?: ComponentType<{ proposal: TableProposal; shopId?: string }>
}

export const TreasuryContext = createContext<TreasuryTools | null>(null)
export const useTreasury = () => useContext(TreasuryContext)

/** The id the row's toggle names its mark by (`aria-describedby`). */
export const listingMarkId = (listingId: string) => `listing-mark-${listingId}`
