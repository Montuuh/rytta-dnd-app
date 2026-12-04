import { createContext, useContext, type ComponentType } from 'react'

/**
 * RYT-192 to RYT-195 (ADR 062): what the campaign's AI layer offers the screens that create and
 * prepare things, without those features depending on it. Each piece is `undefined` when the
 * reader may not use it (not enabled, not the DM, demo or signed out).
 */

/** The content kinds the Forge drafts for a campaign. */
export type ForgeContentKind = 'creature' | 'spell' | 'feature' | 'feat' | 'item'

/**
 * A creature draft as the bestiary builds one (`block` is a StatBlock, `core` its size, type, CR
 * and legendary count); a glossary or storeroom draft in that feature's own draft shape. The
 * owner of each place knows its type; the layer only converts.
 */
export type ForgedDraft =
  | {
      kind: 'creature'
      block: unknown
      core: { size: string; type: string; cr: string; legendary: number }
      /** The CR the DM asked for, when Rytta's estimate still misses it (P4 A). */
      requestedCr: string | null
    }
  | { kind: 'glossary'; draft: unknown }
  /** RYT-221: a Player's draft carries the Forge's balance note for the DM. */
  | { kind: 'item'; draft: unknown; balanceNote?: string }
  /** A Library draft: the `rytta-content` entry, both languages, for the pack import (P7 A). */
  | { kind: 'entry'; entry: unknown }

export type ForgePanelProps = {
  kind: ForgeContentKind
  /** Spell, feature, feat or a rule for the glossary; `kind` picks the first one shown. */
  kinds?: ForgeContentKind[]
  onDraft: (draft: ForgedDraft) => void
  /** Leaves the Forge for the place's own way of creating. */
  onBack?: () => void
  /** The bestiary's CR medians, so Rytta can compute a drafted creature's CR (P4 A). */
  baselines?: readonly unknown[]
  /** Above an editor that has its own primary "Save": the panel's buttons stay secondary. */
  embedded?: boolean
  /** Whether a draft is on screen or being written, so closing the editor asks first. */
  onPending?: (pending: boolean) => void
  /** RYT-221: a Player drafts an item to propose to the DM. */
  purpose?: 'proposal'
  /** RYT-224: the item a Player's change starts from (its storeroom draft); the Forge revises it. */
  base?: unknown
}

/** What a table "Propose" fills: the place converts and checks it against its own data. */
export type TableProposal =
  | { kind: 'encounter'; title: string; note: string; creatures: { ref: string; count: number }[] }
  | { kind: 'shop'; itemIds: string[] }
  | { kind: 'loot'; items: { itemId: string; quantity: number }[]; note: string }
  | { kind: 'hook'; title: string; summary: string; body: string }
  | { kind: 'npc'; name: string; look: string; wants: string; knows: string }

export type ProposeProps = {
  kind: TableProposal['kind']
  /** What the place already knows: the shop's name, the scene, a CR… sent with the request. */
  context?: string
  /** What the proposal is for, so the Treasury can check it (a shop's stock): RYT-209. */
  subject?: { shopId: string }
  /** Choices the place offers beside the description (an encounter's difficulty). */
  fields?: Record<string, string | number>
  /** One line the place computes for a proposal (XP and difficulty, item names); null hides it. */
  describe?: (proposal: TableProposal) => string | null
  /** Whether the place can use a proposal (its creatures or items exist); "Use" hides when not. */
  usable?: (proposal: TableProposal) => boolean
  onProposal: (proposal: TableProposal) => void
  disabled?: boolean
}

export type AiTools = {
  campaignId: string
  /** "Describe": a content draft that opens in the place's editor (P1 A). */
  ForgePanel?: ComponentType<ForgePanelProps>
  /** RYT-221: the Forge in a Player's item proposal, when the campaign has it (P4 B). */
  ProposalForge?: ComponentType<Omit<ForgePanelProps, 'kind' | 'kinds' | 'purpose'>>
  /** "Propose" inside an encounter, a shop, the loot or a new quest (P10 A, P11 A, P12 A). */
  Propose?: ComponentType<ProposeProps>
  /** The Oracle sheet, with a first question or about the reader's own character (P13 A). */
  openOracle?: (seed?: { question?: string; about?: 'character' }) => void
  /** The DM Center's adventures and jobs in preparation (P18 A, P21 A). */
  JobsPanel?: ComponentType
  /** RYT-218 (S12 B): the campaign's AI includes the Forge, so a chapter's pen holder may ask
   * for prose. */
  chapterProse?: true
}

export const AiToolsContext = createContext<AiTools | null>(null)
export const useAiTools = () => useContext(AiToolsContext)
