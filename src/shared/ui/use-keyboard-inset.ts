import { useEffect, useState } from 'react'

export type VisibleArea = {
  /** From the bottom of the page's frame to what the reader sees: the on-screen keyboard. */
  inset: number
  /** The height the reader sees. */
  height: number
}
type Viewport = { height: number; offsetTop: number; scale: number }

/**
 * The part of the screen the on-screen keyboard leaves free. The page's frame does not shrink when
 * the keyboard rises, so anything fixed to its bottom edge is covered. With the page zoomed in by
 * hand the visual viewport is smaller for another reason, so its scale is taken out first.
 */
export function visibleArea(frame: number, viewport: Viewport | null): VisibleArea {
  if (!viewport) return { inset: 0, height: frame }
  const zoomed = viewport.scale > 1.01
  const height = Math.min(frame, Math.round(viewport.height * viewport.scale))
  const below = frame - height - (zoomed ? 0 : viewport.offsetTop)
  return { inset: Math.max(0, Math.round(below)), height }
}

const read = () => visibleArea(document.documentElement.clientHeight, window.visualViewport ?? null)

/** `visibleArea` of this screen, followed while `on`. */
export function useKeyboardInset(on: boolean): VisibleArea {
  const [area, setArea] = useState<VisibleArea>(read)
  useEffect(() => {
    if (!on) return
    const follow = () =>
      setArea((last) => {
        const next = read()
        return last.inset === next.inset && last.height === next.height ? last : next
      })
    follow()
    const viewport = window.visualViewport
    window.addEventListener('resize', follow)
    viewport?.addEventListener('resize', follow)
    viewport?.addEventListener('scroll', follow)
    return () => {
      window.removeEventListener('resize', follow)
      viewport?.removeEventListener('resize', follow)
      viewport?.removeEventListener('scroll', follow)
    }
  }, [on])
  return area
}
