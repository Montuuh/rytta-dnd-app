import { Button } from '@mantine/core'
import { RotateCw, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/** Undo, or Retry after a failure, beside the line that says what happened to the cover. */
export function CoverLineAction({ retry, onPress }: { retry?: boolean; onPress: () => void }) {
  const { t } = useTranslation()
  return (
    <Button
      variant="default"
      size="compact-md"
      className="cover-line-action"
      leftSection={
        retry ? <RotateCw size={16} aria-hidden="true" /> : <Undo2 size={16} aria-hidden="true" />
      }
      onClick={onPress}
    >
      {retry ? t('common.retry') : t('start.notice.undo')}
    </Button>
  )
}
