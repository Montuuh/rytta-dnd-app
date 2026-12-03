import { createContext, useContext, type ComponentType } from 'react'

/**
 * RYT-211: what the app offers the screens that promise or pay rewards (quests, the session close),
 * without those depending on the economy. Absent unless the reader is the campaign DM (promises and
 * the gold journal are DM-only).
 */

/** What the DM prefills on the Give gold sheet. Everything is optional; the DM can still change it. */
export type GivePrefill = {
  amount?: number | null
  /** Characters ticked at the start; every active character when absent. */
  characterIds?: string[]
  reason?: string
  questId?: string | null
  encounterId?: string | null
  /** An open promise this payment settles: its amount and quest are fixed by it. */
  promiseId?: string | null
}

export type QuestPromisesProps = {
  campaignId: string
  questId: string
  questTitle: string
  /** The saved status of the quest: "Pay now" leads once it is completed. */
  questStatus: string
  /** The editor's Escape and unsaved-changes guard must know a dialog (or the sheet) is open. */
  onDialogChange?: (open: boolean) => void
}

export type SessionPromisesProps = {
  campaignId: string
  /** The encounter being closed: new promises are linked to it. */
  encounterId?: string | null
  /** Only reads the open promises (the journal's read view). */
  readOnly?: boolean
}

export type PromiseThisProps = {
  campaignId: string
  /** The encounter's planned reward: the editor opens with it as the items note. */
  text: string
  encounterId: string
}

export type PromiseTools = {
  campaignId: string
  /** The Give gold sheet is open (Escape and Back belong to it). */
  giveOpen: boolean
  give: (prefill?: GivePrefill) => void
  charge: () => void
  journal: () => void
  QuestPromises: ComponentType<QuestPromisesProps>
  SessionPromises: ComponentType<SessionPromisesProps>
  PromiseThis: ComponentType<PromiseThisProps>
}

export const PromiseContext = createContext<PromiseTools | null>(null)
export const usePromiseTools = () => useContext(PromiseContext)
