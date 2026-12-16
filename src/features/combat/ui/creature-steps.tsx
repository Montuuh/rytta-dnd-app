import { useEffect, useRef, useState } from 'react'
import { ActionIcon, VisuallyHidden } from '@mantine/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CreatureListItem } from '@/features/bestiary'

/** A press that moves this far sideways, and clearly more sideways than down, is a swipe. */
const swipeDistance = 60
/** Presses that start this close to a side of the screen belong to the system's Back gesture. */
const systemEdge = 24

/**
 * RYT-227: the creature window's steps. Arrows with the names of the creature before and after in
 * the list as it is filtered and sorted, and where this one sits ("3 of 330"). The left and right
 * arrow keys and a sideways swipe on the window step too, unless a field, a menu or a dialog over
 * the window has them. A creature the filters leave out shows no steps.
 */
export function CreatureSteps({
  items,
  current,
  go,
  blocked,
}: {
  items: readonly CreatureListItem[]
  current: string
  go: (key: string) => void
  /** A dialog or viewer is open over the window. */
  blocked: boolean
}) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const at = items.findIndex((item) => item.key === current)
  const before = at > 0 ? items[at - 1] : undefined
  const after = at >= 0 ? items[at + 1] : undefined
  // A step says where it landed, back to the first creature too; opening the window does not
  // (the dialog names the creature).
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
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="menu"]'))
        return
      if (!target?.closest('.bst-window')) return
      event.preventDefault()
      step.current(event.key === 'ArrowLeft' ? -1 : 1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const window_ = root.current?.closest<HTMLElement>('.bst-window')
    if (!window_) return
    let start: { x: number; y: number } | null = null
    const down = (event: PointerEvent) => {
      const edge = event.clientX < systemEdge || event.clientX > innerWidth - systemEdge
      const sideways = (event.target as HTMLElement).closest('.sb-index, table, [data-scroll-x]')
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
  }, [])

  // Not in the list, or alone in it: nothing to step to.
  if (at < 0 || items.length < 2) return <div ref={root} className="bst-steps" />
  return (
    <div ref={root} className="bst-steps">
      <ActionIcon
        variant="default"
        size={44}
        aria-label={
          before ? t('bestiary.steps.previous', { name: before.name }) : t('bestiary.steps.first')
        }
        // Not `disabled`: the arrow keeps focus at the end of the list, so the keys still work.
        data-disabled={!before || blocked || undefined}
        aria-disabled={!before || blocked}
        onClick={() => step.current(-1)}
      >
        <ChevronLeft size={20} aria-hidden="true" />
      </ActionIcon>
      <span className="bst-steps-names" aria-hidden="true">
        <span className="bst-steps-name">{before?.name}</span>
        <span className="bst-steps-count tabular">
          {t('bestiary.steps.count', { at: at + 1, total: items.length })}
        </span>
        <span className="bst-steps-name is-next">{after?.name}</span>
      </span>
      <VisuallyHidden role="status" aria-live="polite">
        {stepped &&
          t('bestiary.steps.where', { name: items[at]!.name, at: at + 1, total: items.length })}
      </VisuallyHidden>
      <ActionIcon
        variant="default"
        size={44}
        aria-label={
          after ? t('bestiary.steps.next', { name: after.name }) : t('bestiary.steps.last')
        }
        data-disabled={!after || blocked || undefined}
        aria-disabled={!after || blocked}
        onClick={() => step.current(1)}
      >
        <ChevronRight size={20} aria-hidden="true" />
      </ActionIcon>
    </div>
  )
}
