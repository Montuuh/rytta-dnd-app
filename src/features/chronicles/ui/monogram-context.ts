import { createContext } from 'react'

/** The cast's distinct monograms (round ten, C1 A), from the people the viewer can see. */
export const MonogramContext = createContext<ReadonlyMap<string, string> | null>(null)
