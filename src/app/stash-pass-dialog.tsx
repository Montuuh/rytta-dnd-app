import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Group, Skeleton, Stack, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useAuth } from '@/features/auth'
import { inventoryQuery } from '@/features/inventory'
import { useStashAction, useStashReasonText } from '@/features/stash'
import { formatGp } from '@/shared/lib/money'
import { Modal } from '@/shared/ui/overlays'
import './stash-pass-dialog.css'

/** Says what a character carries and passes all of it to the stash, worn things included. */
export function StashPassDialog({
  campaignId,
  who,
  onEmpty,
  onClose,
}: {
  campaignId: string
  who: { id: string; name: string }
  /** Their satchel and purse are empty, as read or because all of it has just gone. */
  onEmpty: (characterId: string) => void
  onClose: (leaving?: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const satchel = useQuery(inventoryQuery(state.user?.id ?? '', campaignId, who.id))
  const writer = useStashAction(campaignId)
  const reasonText = useStashReasonText()
  /** What went, in words; the satchel read afterwards is empty. */
  const [passed, setPassed] = useState<string | null>(null)
  /** What was asked for: without an answer the satchel may already read empty. */
  const [asked, setAsked] = useState('')
  const done = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (passed !== null) done.current?.focus()
  }, [passed])

  const read = satchel.data
  const count = read?.stacks.length ?? 0
  const parts = read
    ? [
        ...(count > 0 ? [t('roster.passThings', { count })] : []),
        ...(read.gold === null
          ? [t('roster.passItsGold')]
          : read.gold > 0
            ? [t('roster.passGold', { amount: formatGp(read.gold, i18n.language) })]
            : []),
      ]
    : []
  // A character without a sheet has no satchel to read here; the server passes what there is.
  const carried =
    read === null
      ? t('roster.passAll', { name: who.name })
      : t('roster.passWhat', {
          what: new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(parts),
          name: who.name,
        })
  const what = writer.held ? asked : carried
  const nothing = !!read && parts.length === 0 && !writer.held
  useEffect(() => {
    if (nothing) onEmpty(who.id)
  }, [nothing, onEmpty, who.id])
  const noted = read?.stacks.some((stack) => stack.notes.trim() !== '')
  const close = () => {
    if (!writer.pending) onClose()
  }
  const pass = () => {
    if (writer.reason === 'lost') writer.retry()
    else {
      setAsked(carried)
      writer.send({ kind: 'passAll', characterId: who.id }, () => {
        setPassed(carried)
        onEmpty(who.id)
      })
    }
  }

  return (
    <Modal
      opened
      onClose={close}
      centered
      returnFocus={false}
      title={t(passed === null ? 'roster.pass' : 'roster.passDone')}
      classNames={{ title: 'stash-pass-title' }}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <Stack>
        {passed !== null ? (
          <Text role="status" className="user-copy">
            {passed}
          </Text>
        ) : satchel.isPending ? (
          <div role="status">
            <span className="visually-hidden">{t('roster.passReading')}</span>
            <Skeleton height={20} width="70%" />
          </div>
        ) : satchel.isError && read === undefined ? (
          <Alert color="red" role="alert">
            {t('roster.passReadError')}
          </Alert>
        ) : nothing ? (
          <Text className="user-copy">{t('roster.passNothing', { name: who.name })}</Text>
        ) : (
          <>
            <Text className="user-copy">{what}</Text>
            {noted && (
              <Text size="sm" c="dimmed">
                {t('roster.passNotes')}
              </Text>
            )}
          </>
        )}
        {writer.reason && passed === null && (
          <Alert color="red" role="alert">
            {reasonText(writer.reason)}
          </Alert>
        )}
        <Group justify="flex-end" gap="sm">
          <Button
            ref={done}
            variant={passed === null && !nothing ? 'subtle' : 'default'}
            size="md"
            data-autofocus
            aria-disabled={writer.pending || undefined}
            onClick={close}
          >
            {t(passed === null && !nothing ? 'action.cancel' : 'common.close')}
          </Button>
          {passed !== null ? (
            <Button
              size="md"
              component={Link}
              to={`/campaign/${campaignId}/inventory?view=stash`}
              onClick={() => onClose(true)}
            >
              {t('news.card.seeStash')}
            </Button>
          ) : satchel.isError && read === undefined ? (
            <Button size="md" loading={satchel.isFetching} onClick={() => void satchel.refetch()}>
              {t('common.retry')}
            </Button>
          ) : (
            !nothing &&
            !satchel.isPending && (
              <Button size="md" aria-disabled={writer.pending || undefined} onClick={pass}>
                {t(writer.pending ? 'roster.passing' : 'roster.passConfirm')}
              </Button>
            )
          )}
        </Group>
      </Stack>
    </Modal>
  )
}
