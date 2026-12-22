import { useRef, useState } from 'react'
import { Button, Group, Stack, Text, Textarea } from '@mantine/core'
import { Check, Copy, Share2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useUsername } from '@/features/auth'
import './invite/invite.css'

const statusKeys = {
  copied: 'activation.invite.copied',
  shared: 'invite.email.shared',
  manual: 'activation.invite.copyError',
} as const

/**
 * The text a DM sends to the people invited by email (Rytta sends no email). RYT-245: it carries
 * the table link when the code is loaded, so opening it lands on the table's confirmation, and the
 * DM's username when there is one. The device's share sheet leads where it exists.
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
  const [status, setStatus] = useState<'idle' | 'copied' | 'shared' | 'manual'>('idle')
  const one = emails.length === 1 ? emails[0]! : null
  const username = useUsername().data
  const body = link
    ? one
      ? t('invite.email.textOne', { campaign, link, email: one })
      : t('invite.email.textMany', { campaign, link })
    : t('activation.invite.instructions', {
        campaign,
        email: emails.join(', '),
        url: new URL(import.meta.env.BASE_URL, window.location.origin).href,
      })
  const text = username ? `${t('invite.email.from', { dm: username })} ${body}` : body
  const shared = { title: t('invite.shareTitle', { campaign }), text }
  const canShare =
    typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare(shared))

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
  const share = async () => {
    try {
      await navigator.share(shared)
      setStatus('shared')
    } catch (error) {
      // The person closed the share sheet: nothing to say.
      if (error instanceof DOMException && error.name === 'AbortError') return
      await copy()
    }
  }

  const copyButton = (
    <Button
      data-invite-instructions
      data-autofocus={!canShare || undefined}
      variant={canShare ? 'default' : 'filled'}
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
  )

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
      {canShare && (
        <div className="invite-screen-actions">
          <Button
            data-autofocus
            onClick={() => void share()}
            leftSection={<Share2 size={18} aria-hidden="true" />}
          >
            {t('invite.email.share')}
          </Button>
          {copyButton}
        </div>
      )}
      <Group justify="flex-end" gap="xs">
        <Button variant="subtle" onClick={onClose}>
          {t('activation.invite.done')}
        </Button>
        {!canShare && copyButton}
      </Group>
      {status !== 'idle' && (
        <Text role="status" size="sm">
          {t(statusKeys[status])}
        </Text>
      )}
    </Stack>
  )
}
