import { useLayoutEffect, useState, type RefObject } from 'react'
import { isLow, type RulerBox } from '../domain/place-faces'

/** The width of an element, the size of its letters and whether its leaf is low, before anything is painted. */
export function useRulerBox(ref: RefObject<HTMLElement | null>): RulerBox | null {
  const [box, setBox] = useState<RulerBox | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const leaf = el.closest('.chs-scroll')
    const read = () => {
      const width = el.clientWidth
      const letter = parseFloat(getComputedStyle(el).fontSize)
      const low = leaf !== null && isLow(leaf.clientHeight, letter)
      if (width)
        setBox((was) =>
          was?.width === width && was.letter === letter && was.low === low
            ? was
            : { width, letter, low },
        )
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(el)
    if (leaf) observer.observe(leaf)
    return () => observer.disconnect()
  }, [ref])
  return box
}
