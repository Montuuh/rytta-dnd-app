import { useEffect, useRef } from 'react'

/**
 * RYT-292: tells once that what was open is no longer there, because somebody else took it away. Nothing while
 * `busy`: what this person does closes its own.
 */
export function WhenGone({
  id,
  name,
  busy,
  onGone,
}: {
  /** What is open, or null. */
  id: string | null
  /** What it is called, or null when it is not there. */
  name: string | null
  busy: boolean
  onGone: (name: string) => void
}) {
  const seen = useRef<{ id: string; name: string } | null>(null)
  useEffect(() => {
    if (!id) seen.current = null
    else if (name !== null) seen.current = { id, name }
    const gone = seen.current
    if (!id || name !== null || busy || gone?.id !== id) return
    // What this person just did says its own in the same moment, and then there is nothing open.
    const timer = window.setTimeout(() => onGone(gone.name), 0)
    return () => window.clearTimeout(timer)
  })
  return null
}
