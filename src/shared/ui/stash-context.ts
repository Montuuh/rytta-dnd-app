import { createContext, useContext } from 'react'

type Who = { id: string; name: string }

/** RYT-265: passing what a character without a Player carries to the group's stash. */
export type StashTools = {
  /** Opens the dialog that says what goes and asks. */
  passAll: (who: Who) => void
  /** Whether their satchel and purse were read empty a moment ago: there is nothing to offer. */
  nothingOf: (characterId: string) => boolean
  /** The characters a member plays, asked for before they leave. */
  charactersOf: (userId: string) => Who[]
}

/** Absent unless the reader is the DM of the campaign: only the DM empties somebody's satchel. */
export const StashContext = createContext<StashTools | null>(null)
export const useStashTools = () => useContext(StashContext)
