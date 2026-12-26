import { useEffect, useRef, type KeyboardEventHandler, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react'
import { slideOf } from './ledger-slide'
import './ledger-table.css'

/**
 * The place of a `table.ledger` that may be wider than the screen: then the first column stays, the
 * rest slides, an arrow says there is more, and the frame takes focus so the arrow keys slide it.
 */
export function LedgerFrame({
  label,
  className,
  onKeyDown,
  children,
}: {
  /** What the table is, for whoever reaches the frame with the keyboard. */
  label: string
  className?: string
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
  children: ReactNode
}) {
  const frame = useRef<HTMLDivElement>(null)
  const slide = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const [outer, inner] = [frame.current, slide.current]
    if (!outer || !inner) return
    const read = () => {
      const { slides, more, moved } = slideOf(inner)
      outer.toggleAttribute('data-slides', slides)
      outer.toggleAttribute('data-more', more)
      outer.toggleAttribute('data-moved', moved)
      outer.style.setProperty('--ledger-h', `${outer.offsetHeight}px`)
      if (slides) inner.tabIndex = 0
      else inner.removeAttribute('tabindex')
    }
    read()
    const sizes = new ResizeObserver(read)
    sizes.observe(inner)
    if (inner.firstElementChild) sizes.observe(inner.firstElementChild)
    inner.addEventListener('scroll', read, { passive: true })
    return () => {
      sizes.disconnect()
      inner.removeEventListener('scroll', read)
    }
  }, [])
  return (
    <div ref={frame} className={className ? `ledger-frame ${className}` : 'ledger-frame'}>
      <div
        ref={slide}
        className="ledger-slide"
        role="region"
        aria-label={label}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
      <span className="ledger-more" aria-hidden="true">
        <ChevronRight />
      </span>
    </div>
  )
}

/** A head that sorts. Pressed again, the owner turns the order round. */
export function LedgerHead({
  sorted = null,
  numeric = false,
  className,
  onSort,
  children,
}: {
  sorted?: 'ascending' | 'descending' | null
  numeric?: boolean
  className?: string
  onSort: () => void
  children: ReactNode
}) {
  const Mark = sorted === 'descending' ? ArrowUp : ArrowDown
  const names = [numeric && 'ledger-num', className].filter(Boolean).join(' ')
  return (
    <th scope="col" className={names || undefined} aria-sort={sorted ?? undefined}>
      <button type="button" className="ledger-sort" onClick={onSort}>
        {children}
        {sorted && <Mark aria-hidden="true" />}
      </button>
    </th>
  )
}
