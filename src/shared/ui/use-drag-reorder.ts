import { useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

/**
 * Drag to reorder the rows (`:scope > li`) of a list: the drop index is the row whose middle the
 * pointer is above, so `onDrop(id, index)` gets an index for `moveBefore`.
 */
export function useDragReorder(
  list: RefObject<HTMLElement | null>,
  onDrop: (id: string, index: number) => void,
) {
  const [drag, setDrag] = useState<{ id: string; from: number; drop: number } | null>(null)
  const start = (id: string) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    const grip = event.currentTarget
    const startY = event.clientY
    const rows = () => [...(list.current?.querySelectorAll<HTMLElement>(':scope > li') ?? [])]
    const from = rows().findIndex((row) => row.contains(grip))
    let moved = false
    const dropAt = (y: number) => {
      const all = rows()
      const index = all.findIndex((row) => {
        const rect = row.getBoundingClientRect()
        return y < rect.top + rect.height / 2
      })
      return index < 0 ? all.length : index
    }
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
    const onMove = (e: PointerEvent) => {
      if (!moved && Math.abs(e.clientY - startY) < 6) return
      moved = true
      setDrag({ id, from, drop: dropAt(e.clientY) })
    }
    const onUp = (e: PointerEvent) => {
      stop()
      if (!moved) return
      // The click that ends a drag must not open the grip's menu.
      grip.dataset.dragged = 'true'
      setDrag(null)
      onDrop(id, dropAt(e.clientY))
    }
    const onCancel = () => {
      stop()
      setDrag(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
  }
  /**
   * Row marks while dragging: the dragged row fades and a line shows where it would land, above a
   * row or under the last one; none where the drop would leave it in place.
   */
  const rowState = (id: string, index: number, count: number) => {
    const moving = drag !== null && drag.drop !== drag.from && drag.drop !== drag.from + 1
    return {
      'data-dragging': drag?.id === id || undefined,
      'data-drop': (moving && drag.drop === index) || undefined,
      'data-drop-end': (moving && drag.drop === count && index === count - 1) || undefined,
    }
  }
  return { start, rowState }
}
