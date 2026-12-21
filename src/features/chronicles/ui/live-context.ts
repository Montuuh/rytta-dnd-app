import { createContext, useContext } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import type { Live } from '../domain/live'
import type { Person } from '../domain/chronicle'
import type { useCloseSession, useLiveQueue, useOpenSession } from '../live-api'

/** RYT-218: the open session, the device's queue and the cast the notes mention. */
export type LiveTools = {
  live: UseQueryResult<Live>
  queue: ReturnType<typeof useLiveQueue>
  /** The people the reader may mention, archived ones included for reading old notes. */
  people: Person[]
  /** The DM, not previewing as a Player: may keep a note DM only and close the session. */
  dm: boolean
  openSheet: () => void
  /** The DM's close of the session into its chapter draft. */
  close: ReturnType<typeof useCloseSession>
  /** RYT-255: the DM opens a session before its first note ("Empezar sesión"). */
  start: ReturnType<typeof useOpenSession>
  /** RYT-255: a screen that offers the notes itself hides the floating Note button meanwhile;
   * it must show it again (`false`) when it unmounts. */
  hideButton: (hidden: boolean) => void
}

export const LiveContext = createContext<LiveTools | null>(null)
export const useLiveTools = () => useContext(LiveContext)

/** RYT-218 (S12 B): whether this campaign's AI lets a chapter's pen holder ask for prose. */
export const useProseAvailable = () => useAiTools()?.chapterProse === true
