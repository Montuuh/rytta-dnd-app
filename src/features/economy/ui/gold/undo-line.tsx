import { useEffect, useRef, useState } from 'react'
import { Button } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * One notification line: what happened and, beside it, Undo. With `hideAfter` the line closes its
 * own notification that long after it appeared, but never while the pointer or keyboard focus is
 * on it: the clock restarts when they leave, so a keyboard user can reach Undo and press it.
 */
export function UndoLine({
  id,
  text,
  hideAfter,
  onUndo,
}: {
  id: string
  text: string
  hideAfter?: number
  onUndo: () => Promise<void>
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [held, setHeld] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!hideAfter || held || busy) return
    const timer = setTimeout(() => notifications.hide(id), hideAfter)
    return () => clearTimeout(timer)
  }, [hideAfter, held, busy, id])
  return (
    <div
      className="gd-notice"
      ref={root}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(root.current?.contains(document.activeElement) ?? false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false)
      }}
    >
      <p className="gd-notice-text user-copy">{text}</p>
      <Button
        variant="default"
        size="compact-md"
        className="gd-notice-undo"
        loading={busy}
        leftSection={<Undo2 size={16} aria-hidden="true" />}
        onClick={() => {
          setBusy(true)
          void onUndo().finally(() => setBusy(false))
        }}
      >
        {t('gold.undo')}
      </Button>
    </div>
  )
}
