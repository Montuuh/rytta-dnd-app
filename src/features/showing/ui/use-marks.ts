import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useAuth } from '@/features/auth'
import { useMarkShow } from '../api'
import { loadMarks, saveMarks } from '../data/mark-store'
import { dropMark, dueMarks, settleMarks, withMark } from '../domain/marks'
import type { MyShow } from '../domain/shows'

/**
 * Tells the DM what was opened and closed. A mark that does not get through is kept and sent again
 * with each answer that comes without it, also after a reload. `readAt` changes with every answer.
 */
export function useMarks(
  shows: readonly MyShow[] | undefined,
  readAt: number,
  refetch: () => unknown,
) {
  const userId = useAuth().state.user?.id ?? ''
  const { mutateAsync } = useMarkShow()
  const [marks, setMarks] = useState(() => loadMarks(userId))
  /** Closed on this device: not opened again, whatever the answers say. */
  const [closed, setClosed] = useState<ReadonlySet<string>>(
    () => new Set(Object.keys(marks).filter((id) => marks[id]!.closed)),
  )
  useEffect(() => saveMarks(userId, marks), [userId, marks])

  if (shows) {
    const left = settleMarks(marks, shows, readAt)
    if (left !== marks) setMarks(left)
  }

  const leaving = useRef(new Set<string>())
  const send = useEffectEvent(() => {
    for (const mark of dueMarks(marks, shows ?? [])) {
      const key = `${mark.showId}|${mark.closed}`
      if (leaving.current.has(key)) continue
      leaving.current.add(key)
      void mutateAsync(mark)
        // The answer drops a read on its way, which may bring something newer: it is asked for again.
        .then(() => refetch())
        .catch((error: unknown) => {
          // It is no longer theirs to mark. Anything else waits for the next answer.
          if ((error as { reason?: string }).reason === 'forbidden')
            setMarks((before) => dropMark(before, mark.showId))
        })
        .finally(() => leaving.current.delete(key))
    }
  })
  useEffect(() => send(), [marks, readAt])

  return {
    closed,
    mark(show: MyShow, closing: boolean) {
      if (closing) setClosed((before) => new Set(before).add(show.id))
      if (closing ? show.closed : show.opened) return
      setMarks((before) => withMark(before, show.id, closing, Date.now()))
    },
  }
}
