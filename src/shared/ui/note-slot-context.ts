import { createContext, type ReactNode } from 'react'

/** Where "Nota" is drawn: beside the turn actions of a fight, or in a page's header. */
export type NotePlace = 'turn' | 'head'

/** Given by the layer that owns the session's notes; without it a slot draws nothing. */
export const NoteSlotContext = createContext<((place: NotePlace) => ReactNode) | null>(null)
