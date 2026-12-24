import { useLayoutEffect, useState, type RefObject } from 'react'
import type { RulerBox } from '../domain/place-faces'

/** The width of an element and the size of its letters, known before anything is painted. */
export function useRulerBox(ref: RefObject<HTMLElement | null>): RulerBox | null {
  const [box, setBox] = useState<RulerBox | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => {
      const width = el.clientWidth
      const letter = parseFloat(getComputedStyle(el).fontSize)
      if (width)
        setBox((was) => (was?.width === width && was.letter === letter ? was : { width, letter }))
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return box
}
