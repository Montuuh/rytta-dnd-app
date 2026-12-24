import { createContext, type ReactNode } from 'react'
import type { CheatPinKind } from '@/shared/api/cheat-functions'

/** Something the DM may want at hand in their own leaf of the cheat sheet (RYT-268). */
export type Pinnable = {
  kind: CheatPinKind
  /** As `CheatPin.ref`: a glossary id, a bestiary key or an item's definition. */
  id: string
  name: string
  /** Another id it answers to: the official creature that a campaign version stands for. */
  also?: string
}
/** `word` says "Fijar"; `mark` is the pin alone, where there is no room for the word. */
export type PinLook = 'word' | 'mark'

/** Given by the app's frame to a DM who has that leaf; without it a slot draws nothing. */
export const PinSlotContext = createContext<((what: Pinnable, look: PinLook) => ReactNode) | null>(
  null,
)
