import { useState } from 'react'

/**
 * RYT-200: the first candidate picture that has not failed to load here, and the `onError` of the
 * `<img>` that shows it. Paintings and pack pictures come from other origins (media.rytta.app,
 * files.rytta.app) that can fail while the app works: a failed address is dropped for good (no
 * retry loop), the next candidate takes its place, and with none left `src` is null so the caller
 * draws what it shows without a picture (initials, a glyph, an icon) in the same box.
 */
export function usePicture(...candidates: ReadonlyArray<string | null | undefined>) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const src = candidates.find((url): url is string => Boolean(url) && !failed.has(url!)) ?? null
  const onError = () => {
    if (src) setFailed((before) => new Set(before).add(src))
  }
  return { src, onError }
}
