import { useLayoutEffect } from 'react'
import { ignoreSecondTap } from '@/shared/ui/second-tap'

/** Two taps of one hand are never further apart. */
const pairMs = 500

let pressedAt = Number.NEGATIVE_INFINITY
if (typeof window !== 'undefined')
  window.addEventListener(
    'pointerdown',
    () => {
      pressedAt = performance.now()
    },
    { capture: true, passive: true },
  )

/** Milliseconds until the last press can no longer be the first of two. */
export const pairLeft = () => Math.max(0, pressedAt + pairMs - performance.now())

/** What is under the finger has changed: only a press that has just been made can have a second. */
export function holdSecondTap() {
  const left = pairLeft()
  if (left > 0) ignoreSecondTap(left)
}

/** A sheet, as it opens, as it closes and each time `content` becomes another: the second tap of the
 * press that changed it never lands on what took the place of the first. */
export function useHoldSecondTap(content: string) {
  useLayoutEffect(() => {
    holdSecondTap()
    return holdSecondTap
  }, [content])
}
