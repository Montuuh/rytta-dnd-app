import { useState } from 'react'
import { useShownUrl } from '../api'
import type { ShownPicture } from '../domain/shows'

/**
 * The addresses of something shown: the large one and, until it comes, the small one. A link lives five
 * minutes, so one that fails is asked for again once by itself; after that, the reader asks.
 */
export function useShownPicture(picture: ShownPicture | null) {
  const path = picture?.full_path ?? null
  const full = useShownUrl(path)
  const thumb = useShownUrl(picture?.thumb_path)
  const [tries, setTries] = useState({ path, count: 0, broken: false })
  const now = tries.path === path ? tries : { path, count: 0, broken: false }
  const ask = () => {
    setTries({ path, count: now.count + 1, broken: false })
    void full.refetch()
  }
  const failed = path !== null && !full.isFetching && (now.broken || full.isError)
  return {
    // The same address again would be the same failure for whoever remembers it.
    src: full.data && (now.count > 0 ? `${full.data}#${now.count}` : full.data),
    under: thumb.data ?? null,
    waiting: path !== null && !full.data && !failed,
    failed,
    onError: () => (now.count === 0 ? ask() : setTries({ ...now, broken: true })),
    retry: ask,
  }
}
