import { useRef, useState } from 'react'
import { Alert, Button, Group, Stack, Text, Textarea } from '@mantine/core'
import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/shared/ui/overlays'
import { useAcknowledge } from '../api'
import { RULES_VERSION, type Finding } from '../domain/findings'
import { useFindingText } from './use-finding-text'

const noteLimit = 300

/** "It is intended": the finding stays silent while its inputs hold. The note is optional. */
export function AcceptDialog({
  campaignId,
  finding,
  onClose,
  onDone,
}: {
  campaignId: string
  finding: Finding | null
  onClose: () => void
  onDone: () => void
}) {
  const { t } = useTranslation()
  const { text } = useFindingText()
  const acknowledge = useAcknowledge(campaignId)
  const [note, setNote] = useState('')
  // One request id per attempt: a retry after a lost answer replays instead of duplicating.
  const attempt = useRef<{ requestId: string; id: string } | null>(null)
  const close = () => {
    if (acknowledge.isPending) return
    acknowledge.reset()
    attempt.current = null
    setNote('')
    onClose()
  }
  const submit = () => {
    if (!finding) return
    attempt.current ??= {
      requestId: crypto.randomUUID(),
      id: finding.acknowledgementId ?? crypto.randomUUID(),
    }
    acknowledge.mutate(
      {
        id: attempt.current.id,
        requestId: attempt.current.requestId,
        acknowledgement: {
          rule: finding.rule,
          subject: finding.subject,
          fingerprint: finding.fingerprint,
          rules_version: RULES_VERSION,
          note: note.trim(),
        },
      },
      {
        onSuccess: () => {
          attempt.current = null
          setNote('')
          acknowledge.reset()
          onDone()
        },
      },
    )
  }
  return (
    <Modal
      opened={finding !== null}
      onClose={close}
      title={t('economy.accept.title')}
      closeOnEscape={!acknowledge.isPending}
      closeOnClickOutside={!acknowledge.isPending}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ content: 'tr-accept-dialog' }}
      centered
    >
      {finding && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <Stack gap="md">
            <Text className="user-copy" fw={600}>
              {text(finding).headline}
            </Text>
            <Text size="sm" c="dimmed">
              {t('economy.accept.body')}
            </Text>
            <Textarea
              label={t('economy.accept.note')}
              placeholder={t('economy.accept.notePlaceholder')}
              value={note}
              maxLength={noteLimit}
              autosize
              minRows={2}
              maxRows={5}
              data-autofocus
              onChange={(event) => setNote(event.currentTarget.value)}
            />
            {acknowledge.isError && (
              <Alert color="red" role="alert" icon={<TriangleAlert size={18} aria-hidden="true" />}>
                {t('economy.accept.error')}
              </Alert>
            )}
            <Group justify="flex-end" gap="sm">
              <Button variant="default" onClick={close} disabled={acknowledge.isPending}>
                {t('action.cancel')}
              </Button>
              <Button type="submit" loading={acknowledge.isPending}>
                {t('economy.accept.confirm')}
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  )
}
