import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button, Loader, Text, Textarea } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { failureState, onFailureState, tellProblem } from '@/shared/lib/failures'
import { ContentSheet } from '@/shared/ui/content-sheet'

/**
 * F3 A: a problem that Rytta cannot notice, in the words of whoever has it. It stays mounted while its
 * sheet is closed: closing it to look at the screen again loses nothing of what was written, and what
 * was on its way when it closed is said all the same.
 */
export function TellProblem({
  opened,
  onClose,
  finalFocus,
}: {
  opened: boolean
  onClose: () => void
  finalFocus: () => HTMLElement | null
}) {
  const { t } = useTranslation()
  const [shown, setShown] = useState(opened)
  if (opened && !shown) setShown(true)
  const [words, setWords] = useState('')
  const [report, setReport] = useState<string | null>(null)
  const state = useSyncExternalStore(onFailureState, () => failureState(report))
  const sending = state === 'sending'
  // What the answer finds when it comes.
  const now = useRef({ opened, onClose })
  useEffect(() => {
    now.current = { opened, onClose }
  })
  useEffect(() => {
    if (!report) return
    const settle = () => {
      const answer = failureState(report)
      if (answer === 'refused') {
        if (!now.current.opened) notifications.show({ color: 'red', message: t('tell.refused') })
      } else if (answer === 'sent' || answer === 'waiting') {
        // Without a connection it is kept and leaves later: for whoever wrote it, that is done too.
        notifications.show({ message: t(answer === 'sent' ? 'tell.sent' : 'tell.waiting') })
        setReport(null)
        setWords('')
        now.current.onClose()
      }
    }
    return onFailureState(settle)
  }, [report, t])
  if (!shown) return null
  return (
    <ContentSheet
      open={opened}
      onClose={onClose}
      onClosed={() => setShown(false)}
      finalFocus={finalFocus}
      title={t('tell.title')}
    >
      <form
        className="tw:grid tw:gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (words.trim() && !sending) setReport(tellProblem(words))
        }}
      >
        <Textarea
          label={t('tell.what')}
          value={words}
          onChange={(event) => setWords(event.currentTarget.value)}
          readOnly={sending}
          maxLength={1000}
          autosize
          minRows={4}
          maxRows={10}
        />
        <Text size="sm" c="dimmed">
          {t('tell.with')}
        </Text>
        {state === 'refused' && (
          <Text size="sm" role="alert">
            {t('tell.refused')}
          </Text>
        )}
        {/* Not `loading`: a disabled button would drop the focus while it waits. */}
        <Button
          type="submit"
          fullWidth
          disabled={!words.trim()}
          aria-disabled={sending || undefined}
          aria-busy={sending || undefined}
          leftSection={sending ? <Loader size={16} aria-hidden="true" /> : undefined}
        >
          {t('tell.send')}
        </Button>
      </form>
    </ContentSheet>
  )
}
