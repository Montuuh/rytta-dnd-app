import { Button } from '@mantine/core'
import { Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/** The fix notification: what was done and, one tap away, Undo. */
export function UndoNotice({ text, onUndo }: { text: string; onUndo: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="fx-notice">
      <span>{text}</span>
      <Button
        variant="default"
        size="sm"
        leftSection={<Undo2 size={16} aria-hidden="true" />}
        aria-label={t('fix.undoAria')}
        onClick={onUndo}
        className="fx-undo"
      >
        {t('fix.undo')}
      </Button>
    </div>
  )
}
