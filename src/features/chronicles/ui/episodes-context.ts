import { createContext, useContext } from 'react'

/**
 * E1 A: opens the episodes sheet from wherever an episode is shown. The stepper marks the moment
 * of the story; a chapter marks its own episode and decides what picking another one does.
 */
export type OpenEpisodes = (from?: { episode: number; onPick: (episode: number) => void }) => void

export const EpisodesContext = createContext<OpenEpisodes | null>(null)

export const useOpenEpisodes = () => useContext(EpisodesContext)
