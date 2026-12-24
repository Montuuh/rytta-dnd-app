import { useEffect, useState } from 'react'
import type { Showable } from '@/shared/ui/show-context'
import { useSourceUrl } from '../api'

/** The address a picture is on this screen with, before it is sent. */
export function useLocalPicture(what: Showable | File | null): string | null {
  const file = what instanceof File ? what : null
  const showable = what instanceof File ? null : what
  const signed = useSourceUrl(showable)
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
  if (file) return held?.file === file ? held.url : null
  return showable?.src ?? signed ?? null
}
