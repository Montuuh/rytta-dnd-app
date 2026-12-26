import { useEffect, useState } from 'react'
import type { Showable } from '@/shared/ui/show-context'
import { useSourceUrl } from '../api'

/** A signed address is kept for this long; one older than that may have run out where it was kept. */
const freshMs = 45_000

/**
 * The address a picture is on this screen with, before it is sent. The one it came with lives an hour,
 * and a poster may take longer to write: then another one is asked for. `failed`: there is none to draw,
 * which says nothing against the picture unless it is a file of this device.
 */
export function useLocalPicture(what: Showable | File | null) {
  const file = what instanceof File ? what : null
  const showable = what instanceof File ? null : what
  const [bad, setBad] = useState<ReadonlySet<string>>(() => new Set())
  const given = showable?.src && !bad.has(showable.src) ? showable.src : null
  const signed = useSourceUrl(showable && !given ? { ...showable, src: null } : null)
  const [held, setHeld] = useState<{ file: File; url: string } | null>(null)
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    // Made here and not while rendering, so that each one is let go of.
    const timer = window.setTimeout(() => setHeld({ file, url }), 0)
    return () => {
      window.clearTimeout(timer)
      URL.revokeObjectURL(url)
    }
  }, [file])
  const own = file ? (held?.file === file ? held.url : null) : (given ?? signed.data ?? null)
  const src = own && !bad.has(own) ? own : null
  return {
    src,
    failed:
      src === null && !signed.isFetching && (signed.isError || (own !== null && bad.has(own))),
    onError: () => {
      if (!src) return
      if (src === signed.data && signed.dataUpdatedAt < Date.now() - freshMs) void signed.refetch()
      setBad((before) => new Set(before).add(src))
    },
  }
}
