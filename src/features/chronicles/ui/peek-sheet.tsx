import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Drawer } from '@/shared/ui/overlays'

/**
 * H4 A: the phone's editing sheet. It opens to 42% of the screen, so the map above still shows
 * what it edits, and a drag on its grip (or a tap) stretches it up or brings it back down; a drag
 * down from the low height closes it. It does not block the map: a tap on someone else edits them.
 */
/** The share of the screen's height the sheet opens to. */
export const peekShare = 0.42

export function PeekSheet({
  opened,
  onClose,
  label,
  children,
  closeOnEscape = true,
}: {
  opened: boolean
  onClose: () => void
  label: string
  children: ReactNode
  /** RYT-240: false while a dialog opened from the sheet is up, so Escape closes that only. */
  closeOnEscape?: boolean
}) {
  const { t } = useTranslation()
  const [full, setFull] = useState(false)
  const [wasOpen, setWasOpen] = useState(opened)
  if (opened !== wasOpen) {
    setWasOpen(opened)
    if (!opened) setFull(false)
  }
  const start = useRef<number | null>(null)
  const dragged = useRef(false)
  const content = useRef<HTMLDivElement>(null)
  // The sheet takes the focus when it opens, as a dialog would, but does not trap it.
  useEffect(() => {
    if (!opened) return
    const frame = requestAnimationFrame(() =>
      content.current
        ?.querySelector<HTMLElement>('[tabindex="-1"]')
        ?.focus({ preventScroll: true }),
    )
    return () => cancelAnimationFrame(frame)
  }, [opened])
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="bottom"
      size={full ? '92dvh' : `${peekShare * 100}dvh`}
      withOverlay={false}
      lockScroll={false}
      trapFocus={false}
      closeOnClickOutside={false}
      closeOnEscape={closeOnEscape}
      withCloseButton={false}
      attributes={{ content: { 'aria-label': label } }}
      classNames={{ content: 'thr-sheet', body: 'thr-sheet-body' }}
      data-full={full || undefined}
    >
      <button
        type="button"
        className="thr-sheet-grip"
        aria-label={full ? t('threads.sheet.shrink') : t('threads.sheet.grow')}
        aria-expanded={full}
        onPointerDown={(event) => {
          start.current = event.clientY
          dragged.current = false
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerUp={(event) => {
          const from = start.current
          start.current = null
          if (from === null) return
          const moved = event.clientY - from
          if (Math.abs(moved) < 24) return
          dragged.current = true
          if (moved < 0) setFull(true)
          else if (full) setFull(false)
          else onClose()
        }}
        onPointerCancel={() => {
          start.current = null
        }}
        onClick={() => {
          if (dragged.current) {
            dragged.current = false
            return
          }
          setFull((f) => !f)
        }}
      >
        <span aria-hidden="true" />
      </button>
      <div ref={content} className="thr-sheet-content">
        {children}
      </div>
    </Drawer>
  )
}
