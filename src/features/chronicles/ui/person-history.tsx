import { Alert, Button, Loader, Stack, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { Drawer } from '@/shared/ui/overlays'
import { useEscapeFirst } from '@/shared/ui/use-escape-first'
import { usePhone } from '@/shared/ui/use-viewport'
import { useChronicleWrites, usePersonHistory } from '../api'
import { playerHistory, type Person, type Revision } from '../domain/chronicle'
import { useSaveFailed } from './feedback'
import { RedactButton } from './redact-button'
import { authorName, isRedacted, revisionText, when } from './words'

/** Every change of a person, its life line and its note, newest first; any can be restored. */
export function PersonHistory({
  person,
  opened,
  onClose,
}: {
  person: Person
  opened: boolean
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const history = usePersonHistory(opened ? person.id : null)
  const writes = useChronicleWrites()
  const campaign = useCampaign()
  const failed = useSaveFailed()
  // Over the phone sheet, Escape closes the history alone.
  useEscapeFirst(opened && phone, onClose)
  const seen = new Set<string>()
  // The DM previewing as a Player reads exactly the history a Player would.
  const visible = campaign.role === 'dm' ? (history.data ?? []) : playerHistory(history.data ?? [])
  const count = new Map<string, number>()
  for (const revision of visible) {
    const key = `${revision.kind}:${revision.element_id}`
    count.set(key, (count.get(key) ?? 0) + 1)
  }
  const rows = visible.map((revision) => {
    const key = `${revision.kind}:${revision.element_id}`
    const newest = !seen.has(key)
    seen.add(key)
    // "Current" only tells something when there are older versions to go back to.
    return { revision, newest, current: newest && (count.get(key) ?? 0) > 1 }
  })
  // Focus stays in the history, so Escape closes it alone: on the list once the restored row has
  // lost its button, back on the button when the restore was refused.
  const refocus = (target: () => HTMLElement | null) =>
    requestAnimationFrame(() => requestAnimationFrame(() => target()?.focus()))
  const restore = async (revision: Revision, button: HTMLElement) => {
    try {
      await writes.restore.mutateAsync({ revision: revision.id, personId: person.id })
      notifications.show({ message: t('chronicles.restoredDone') })
      refocus(() => document.querySelector<HTMLElement>('.chr-revisions'))
    } catch (error) {
      failed(error)
      refocus(() => (button.isConnected ? button : document.querySelector('.chr-revisions')))
    }
  }
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 'md'}
      title={t('chronicles.historyTitle', { name: person.name })}
      closeOnEscape={!phone}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ title: 'chr-sheet-title user-copy', content: 'chr-history' }}
    >
      {history.isPending ? (
        <Loader aria-label={t('common.loading')} />
      ) : history.isError ? (
        <Alert color="red" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t('chronicles.historyError')}</Text>
            <Button size="sm" variant="default" onClick={() => void history.refetch()}>
              {t('common.retry')}
            </Button>
          </Stack>
        </Alert>
      ) : rows.length === 0 ? (
        <Text c="dimmed">{t('chronicles.historyEmpty')}</Text>
      ) : (
        <ol className="chr-revisions" tabIndex={-1} aria-label={t('chronicles.history')}>
          {rows.map(({ revision, newest, current }) => {
            const removed = revision.action === 'delete'
            const erased = isRedacted(revision.snapshot)
            // The newest change of an element is what it is now; a removed fact can come back.
            const canRestore =
              !erased &&
              (!newest || (removed && revision.kind === 'fact')) &&
              !(revision.kind === 'note' && removed)
            return (
              <li key={revision.id}>
                <div className="chr-revision-text">
                  <span className="user-copy">{revisionText(t, revision, person.name)}</span>
                  <span className="chr-meta">
                    {t('chronicles.by', {
                      name: authorName(t, revision.author),
                      time: when(revision.at, i18n.language),
                    })}
                  </span>
                </div>
                {canRestore ? (
                  <Button
                    variant="default"
                    size="sm"
                    loading={
                      writes.restore.isPending && writes.restore.variables?.revision === revision.id
                    }
                    onClick={(event) => void restore(revision, event.currentTarget)}
                  >
                    {removed ? t('chronicles.bringBack') : t('chronicles.restore')}
                  </Button>
                ) : current ? (
                  <span className="chr-meta">{t('chronicles.current')}</span>
                ) : null}
                {campaign.role === 'dm' && !erased && (
                  <RedactButton
                    pending={
                      writes.redact.isPending && writes.redact.variables?.revision === revision.id
                    }
                    onRedact={() =>
                      writes.redact
                        .mutateAsync({ revision: revision.id, personId: person.id })
                        .then(() => notifications.show({ message: t('chronicles.redactDone') }))
                        .catch(failed)
                    }
                  />
                )}
              </li>
            )
          })}
        </ol>
      )}
    </Drawer>
  )
}
