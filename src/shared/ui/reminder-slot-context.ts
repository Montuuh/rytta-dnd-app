import { createContext, type ReactNode } from 'react'

/** Where a screen offers a notice on the phone. */
export type ReminderPlace =
  | { place: 'turn' }
  | {
      place: 'next-session'
      startsAt: string
      timeZone: string
      daySetAt: string
      going: boolean | null
    }

/** Given by the layer that owns the notices; without it a slot draws nothing. */
export const ReminderSlotContext = createContext<((place: ReminderPlace) => ReactNode) | null>(null)
