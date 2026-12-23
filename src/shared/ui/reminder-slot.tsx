import { useContext } from 'react'
import { ReminderSlotContext, type ReminderPlace } from './reminder-slot-context'

/** The place a screen keeps for the offer of a notice. The notices layer decides whether there is one. */
export function ReminderSlot(props: ReminderPlace) {
  return useContext(ReminderSlotContext)?.(props) ?? null
}
