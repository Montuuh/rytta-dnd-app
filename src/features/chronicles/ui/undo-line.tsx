import { useState } from 'react'
import { Button } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusLost } from '@/shared/ui/focus-lost'

/** A notification line: what happened and Undo beside it. */
export function UndoLine({
  id,
  text,
  onUndo,
  restore,
}: {
  id: string
  text: string
  onUndo: () => Promise<void>
  /** Puts the keyboard back on the page once the notice closes after Undo, if it was in the notice. */
  restore?: () => void
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  return (
    <div className="chr-notice">
      <span className="user-copy">{text}</span>
      <Button
        variant="default"
        size="compact-md"
        // A finger's 44px, as its close button beside it, not grown with the text size (Mantine's
        // sizes scale with it; a plain style does not).
        style={{ minHeight: '44px' }}
        loading={busy}
        leftSection={<Undo2 size={16} aria-hidden="true" />}
        onClick={() => {
          setBusy(true)
          void onUndo().finally(() => {
            setBusy(false)
            notifications.hide(id)
            // The notice and its button go away: the keyboard is not left on the page's body.
            requestAnimationFrame(() => {
              if (focusLost('.chr-notice')) restore?.()
            })
          })
        }}
      >
        {t('chronicles.undo')}
      </Button>
    </div>
  )
}
