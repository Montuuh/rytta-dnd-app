import { useEffect, useMemo, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { PinSlotContext, type Pinnable, type PinLook } from '@/shared/ui/pin-slot-context'
import { followPaper, ownSheetKey, paperAtRisk, pushPapers } from '../data/papers'
import { PinButton } from './pin-button'
import { useSheetPlace } from './place'

/**
 * What the pages and the sheet itself offer to be pinned goes through here, and so does the paper
 * when its leaf is closed. Without a campaign of the DM's own at hand there is neither.
 */
export function PinHost({ children }: { children: ReactNode }) {
  const { userId, campaignId } = useSheetPlace()
  const cache = useQueryClient()
  const place = useMemo(
    () => (userId && campaignId ? { userId, campaignId } : null),
    [userId, campaignId],
  )
  useEffect(() => {
    followPaper(place, userId, cache)
    if (!place) return
    return () => cache.removeQueries({ queryKey: ownSheetKey(place), exact: true })
  }, [place, userId, cache])
  useEffect(() => {
    const onUnload = (event: BeforeUnloadEvent) => {
      if (paperAtRisk()) event.preventDefault()
    }
    // Hidden, the tab may never come back; seen again, the signal may have.
    document.addEventListener('visibilitychange', pushPapers)
    window.addEventListener('online', pushPapers)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      document.removeEventListener('visibilitychange', pushPapers)
      window.removeEventListener('online', pushPapers)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [])
  const slot = useMemo(
    () =>
      place &&
      ((what: Pinnable, look: PinLook) => (
        <PinButton key={`${what.kind}:${what.id}`} place={place} what={what} look={look} />
      )),
    [place],
  )
  return <PinSlotContext value={slot}>{children}</PinSlotContext>
}
