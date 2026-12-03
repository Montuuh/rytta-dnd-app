import { useState } from 'react'
import { Button } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/** A notification line: what happened and Undo beside it. */
export function UndoLine({
  id,
  text,
  onUndo,
}: {
  id: string
  text: string
  onUndo: () => Promise<void>
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  return (
    <div className="chr-notice">
      <span className="user-copy">{text}</span>
      <Button
        variant="default"
        size="compact-md"
        loading={busy}
        leftSection={<Undo2 size={16} aria-hidden="true" />}
        onClick={() => {
          setBusy(true)
          void onUndo().finally(() => {
            setBusy(false)
            notifications.hide(id)
          })
        }}
      >
        {t('chronicles.undo')}
      </Button>
    </div>
  )
}
