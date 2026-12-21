import { useRef, useState } from 'react'
import { Button, Group, Stack, Text, Textarea } from '@mantine/core'
import { Check, Copy } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * The text a DM sends to the people invited by email (Rytta sends no email). RYT-245: it carries
 * the table link when the code is loaded, so opening it lands on the table's confirmation.
 */
export function InviteInstructions({
  emails,
  campaign,
  link,
  onClose,
}: {
  emails: string[]
  campaign: string
  /** The table link; without it the text points at Rytta and My campaigns. */
  link: string | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const instructions = useRef<HTMLTextAreaElement>(null)
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle')
  const one = emails.length === 1 ? emails[0]! : null
  const text = link
    ? one
      ? t('invite.email.textOne', { campaign, link, email: one })
      : t('invite.email.textMany', { campaign, link })
    : t('activation.invite.instructions', {
        campaign,
        email: emails.join(', '),
        url: new URL(import.meta.env.BASE_URL, window.location.origin).href,
      })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('copied')
    } catch {
      setStatus('manual')
      instructions.current?.focus()
      instructions.current?.select()
    }
  }

  return (
    <Stack>
      {one && (
        <Text fw={600} className="user-copy">
          {t('activation.invite.created', { email: one })}
        </Text>
      )}
      <Textarea
        ref={instructions}
        label={t('activation.invite.share')}
        value={text}
        readOnly
        autosize
        minRows={3}
      />
      <Group justify="flex-end" gap="xs">
        <Button variant="subtle" onClick={onClose}>
          {t('activation.invite.done')}
        </Button>
        <Button
          data-invite-instructions
          data-autofocus
          onClick={() => void copy()}
          leftSection={
            status === 'copied' ? (
              <Check size={18} aria-hidden="true" />
            ) : (
              <Copy size={18} aria-hidden="true" />
            )
          }
        >
          {t('activation.invite.copy')}
        </Button>
      </Group>
      {status !== 'idle' && (
        <Text role="status" size="sm">
          {t(status === 'copied' ? 'activation.invite.copied' : 'activation.invite.copyError')}
        </Text>
      )}
    </Stack>
  )
}
