import { Button } from '@mantine/core'
import { CloudUpload, Feather, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { NotePlace } from '@/shared/ui/note-slot-context'

/**
 * RYT-262 (B2): "Nota" where a screen keeps a place for it, always a quiet button. The mark on its
 * corner counts what this device has not sent, so the button is as wide with it as without it.
 */
export function NoteButton({
  place,
  waiting,
  failed,
  onOpen,
}: {
  place: NotePlace
  waiting: number
  failed: number
  onOpen: (opener: HTMLElement) => void
}) {
  const { t } = useTranslation()
  const count = waiting || failed
  return (
    <Button
      variant="default"
      className="live-quill"
      data-place={place}
      // Safari gives a clicked button no focus, so it names itself as what opened the sheet.
      onClick={(event) => onOpen(event.currentTarget)}
      aria-label={
        waiting
          ? t('live.openWaiting', { count: waiting })
          : failed
            ? t('live.openFailed', { count: failed })
            : undefined
      }
      leftSection={<Feather aria-hidden="true" />}
      rightSection={
        count > 0 && (
          <span className="live-count" data-failed={!waiting || undefined} aria-hidden="true">
            {waiting ? <CloudUpload /> : <TriangleAlert />}
            {count}
          </span>
        )
      }
    >
      {t('live.button')}
    </Button>
  )
}
