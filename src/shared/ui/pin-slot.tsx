import { useContext } from 'react'
import { PinSlotContext, type Pinnable, type PinLook } from './pin-slot-context'

/** The place a screen keeps for "Fijar". The cheat sheet decides whether there is a button. */
export function PinSlot({ look = 'word', ...what }: Pinnable & { look?: PinLook }) {
  return useContext(PinSlotContext)?.(what, look) ?? null
}
