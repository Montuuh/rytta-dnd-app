import { useEffect, useRef, useState } from 'react'
import { ActionIcon, VisuallyHidden } from '@mantine/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'

/** A press that moves this far sideways, and clearly more sideways than down, is a swipe. */
const swipeDistance = 60
/** Presses that start this close to a side of the screen belong to the system's Back gesture. */
const systemEdge = 24

export type StepLabels = {
  previous: (name: string) => string
  next: (name: string) => string
  first: string
  last: string
  count: (at: number, total: number) => string
  where: (name: string, at: number, total: number) => string
}

/**
 * Steps through a list from the window that shows one of its entries (RYT-227 creature window,
 * the storeroom's pack item sheet): arrows that name the entry before and after, where this one
 * sits ("3 of 330"), the left and right arrow keys and a sideways swipe inside `scope`, unless a
 * field, a menu or a dialog over the window has them. An entry the list leaves out shows no steps.
 * `prefix` names the classes (`prefix`, `prefix-names`, `prefix-name`, `prefix-count`).
 */
export function ListSteps({
  items,
  current,
  go,
  blocked = false,
  scope,
  prefix,
  labels,
  noSwipe,
}: {
  items: readonly { key: string; name: string }[]
  current: string
  go: (key: string) => void
  /** A dialog or viewer is open over the window. */
  blocked?: boolean
  /** Selector of the window the keys and the swipe belong to. */
  scope: string
  prefix: string
  labels: StepLabels
  /** Parts of the window that scroll sideways themselves, where a swipe does not step. */
  noSwipe?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const at = items.findIndex((item) => item.key === current)
  const before = at > 0 ? items[at - 1] : undefined
  const after = at >= 0 ? items[at + 1] : undefined
  // A step says where it landed, back to the first entry too; opening the window does not
  // (the dialog names the entry).
  const [stepped, setStepped] = useState(false)
  const step = useRef<(by: -1 | 1) => void>(() => undefined)
  // Where the last step went: a second press before the window has rendered the first one steps
  // on from there instead of being lost.
  const cursor = useRef(current)
  useEffect(() => {
    cursor.current = current
  }, [current])
  useEffect(() => {
    step.current = (by) => {
      const from = items.findIndex((item) => item.key === cursor.current)
      const next = from < 0 ? undefined : items[from + by]
      if (!next || blocked) return
      cursor.current = next.key
      setStepped(true)
      go(next.key)
    }
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target as HTMLElement | null
      if (
        target?.closest(
          'input:not([type="checkbox"]), textarea, select, [contenteditable="true"], [role="menu"]',
        )
      )
        return
      if (!target?.closest(scope)) return
      event.preventDefault()
      step.current(event.key === 'ArrowLeft' ? -1 : 1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [scope])

  useEffect(() => {
    const window_ = root.current?.closest<HTMLElement>(scope)
    if (!window_) return
    let start: { x: number; y: number } | null = null
    const down = (event: PointerEvent) => {
      const edge = event.clientX < systemEdge || event.clientX > innerWidth - systemEdge
      const sideways = noSwipe ? (event.target as HTMLElement).closest(noSwipe) : null
      start =
        event.pointerType === 'touch' && !edge && !sideways
          ? { x: event.clientX, y: event.clientY }
          : null
    }
    const up = (event: PointerEvent) => {
      if (!start) return
      const dx = event.clientX - start.x
      const dy = event.clientY - start.y
      start = null
      if (Math.abs(dx) >= swipeDistance && Math.abs(dx) > Math.abs(dy) * 1.5)
        step.current(dx < 0 ? 1 : -1)
    }
    const cancel = () => (start = null)
    window_.addEventListener('pointerdown', down, { passive: true })
    window_.addEventListener('pointerup', up, { passive: true })
    window_.addEventListener('pointercancel', cancel)
    return () => {
      window_.removeEventListener('pointerdown', down)
      window_.removeEventListener('pointerup', up)
      window_.removeEventListener('pointercancel', cancel)
    }
  }, [scope, noSwipe])

  // Not in the list, or alone in it: nothing to step to.
  if (at < 0 || items.length < 2) return <div ref={root} className={prefix} />
  return (
    <div ref={root} className={prefix}>
      <ActionIcon
        variant="default"
        size={44}
        aria-label={before ? labels.previous(before.name) : labels.first}
        // Not `disabled`: the arrow keeps focus at the end of the list, so the keys still work.
        data-disabled={!before || blocked || undefined}
        aria-disabled={!before || blocked}
        onClick={() => step.current(-1)}
      >
        <ChevronLeft size={20} aria-hidden="true" />
      </ActionIcon>
      <span className={`${prefix}-names`} aria-hidden="true">
        <span className={`${prefix}-name`}>{before?.name}</span>
        <span className={`${prefix}-count tabular`}>{labels.count(at + 1, items.length)}</span>
        <span className={`${prefix}-name is-next`}>{after?.name}</span>
      </span>
      <VisuallyHidden role="status" aria-live="polite">
        {stepped && labels.where(items[at]!.name, at + 1, items.length)}
      </VisuallyHidden>
      <ActionIcon
        variant="default"
        size={44}
        aria-label={after ? labels.next(after.name) : labels.last}
        data-disabled={!after || blocked || undefined}
        aria-disabled={!after || blocked}
        onClick={() => step.current(1)}
      >
        <ChevronRight size={20} aria-hidden="true" />
      </ActionIcon>
    </div>
  )
}
