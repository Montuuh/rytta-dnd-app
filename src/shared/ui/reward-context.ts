import { createContext, useContext } from 'react'

/**
 * RYT-210: where the reward sheet was asked for, so its closing action fits the place (from the
 * loot drawer it goes back to the loot; from the end of combat or the campaign search it opens it).
 */
export type RewardSource = 'loot' | 'combat' | 'switcher'

/** What the app offers the screens that hand out rewards, without those depending on the economy. */
export type RewardTools = { open: (source: RewardSource) => void }

/** The moment a place already knows (the fight's difficulty), so the sheet opens on it. */
export type RewardMoment = 'low' | 'moderate' | 'high' | 'minorQuest' | 'majorQuest' | 'arcEnd'

let hint: RewardMoment | null = null
/** Set by the entry just before it opens the sheet; the sheet reads it once when it mounts. */
export const setRewardHint = (moment: RewardMoment | null) => {
  hint = moment
}
export const rewardHint = () => hint

/** Absent unless the reader is the DM of the campaign (the sheet is DM-only). */
export const RewardContext = createContext<RewardTools | null>(null)
export const useRewardTools = () => useContext(RewardContext)
