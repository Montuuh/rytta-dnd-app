import { useContext } from 'react'
import { NoteSlotContext, type NotePlace } from './note-slot-context'

/** The place a screen keeps for "Nota". The notes layer decides whether there is a button. */
export function NoteSlot({ place }: { place: NotePlace }) {
  return useContext(NoteSlotContext)?.(place) ?? null
}
