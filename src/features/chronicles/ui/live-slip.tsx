import { useMemo } from 'react'
import { Button, Loader } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Flag } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { useChronicleAccess } from '../api'
import { liveCode, type LiveNote } from '../domain/live'
import { useLiveTools, type LiveTools } from './live-context'
import { NoteComposer } from './live-composer'
import { NoteLog } from './live-log'
import { UndoLine } from './undo-line'

/** RYT-218 (S1 A): "Sesión de hoy" in the Libro, the open session's notes and a line to add one. */
export function SessionSlip({ bar }: { bar?: React.ReactNode }) {
  const tools = useLiveTools()
  if (!tools) return null
  return <Slip tools={tools} bar={bar} />
}

function Slip({ tools, bar }: { tools: LiveTools; bar?: React.ReactNode }) {
  const { t, i18n } = useTranslation()
  const campaign = useCampaign()
  const { userId } = useChronicleAccess()
  const { live, queue, people, dm } = tools
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])
  const data = live.data
  const session = data?.session ?? null
  const waiting = queue.queue.filter((n) => !n.failed).length

  const remove = async (note: LiveNote) => {
    try {
      await queue.remove.mutateAsync(note)
      const id = `live-deleted-${note.id}`
      notifications.show({
        id,
        message: (
          <UndoLine
            id={id}
            text={t('live.deleted')}
            onUndo={async () => {
              // The note comes back as a new one, at the moment it was taken.
              await queue.add(
                {
                  kind: note.kind,
                  body: note.body,
                  person_id: note.person_id,
                  fact_id: note.kind === 'milestone' ? crypto.randomUUID() : null,
                  picture_id: note.picture?.id ?? null,
                  dm_only: note.dm_only,
                  noted_at: note.noted_at,
                },
                null,
              )
            }}
          />
        ),
        autoClose: 10_000,
        withCloseButton: true,
        closeButtonProps: { 'aria-label': t('common.close'), size: 44 } as never,
      })
    } catch (error) {
      notifications.show({
        color: 'red',
        message: t(`live.failed.${liveCode(error instanceof Error ? error.message : '')}`),
      })
    }
  }

  const started = session
    ? new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' }).format(
        new Date(session.opened_at),
      )
    : null

  return (
    <div className="chr-book-page live-slip">
      {bar && <div className="chr-book-pagebar">{bar}</div>}
      <header className="live-slip-head">
        <h2>{t('live.today')}</h2>
        {data && (
          <p className="live-slip-sub">
            {session
              ? t('live.willBe', { n: session.episode, time: started ?? '' })
              : t('live.firstOpens', { n: data.next_episode })}
          </p>
        )}
        {waiting > 0 && (
          <p className="live-queue" role="status">
            {t('live.waitingCount', { count: waiting })}
          </p>
        )}
        {dm && session && (
          <Button
            component={Link}
            to={`/campaign/${campaign.id}/session?close=1`}
            variant="subtle"
            color="gray"
            className="live-close"
            leftSection={<Flag size={16} aria-hidden="true" />}
          >
            {t('live.close')}
          </Button>
        )}
      </header>
      {live.isPending ? (
        <Loader aria-label={t('common.loading')} />
      ) : !data ? (
        <p className="live-warning" role="alert">
          {t('live.error')}{' '}
          <Button variant="default" size="compact-md" onClick={() => void live.refetch()}>
            {t('common.retry')}
          </Button>
        </p>
      ) : (
        <NoteLog
          notes={data.notes}
          queued={queue.queue}
          people={byId}
          me={userId}
          dm={dm}
          onDelete={session ? (note) => void remove(note) : undefined}
          deleting={queue.remove.isPending ? (queue.remove.variables?.id ?? null) : null}
          onRetry={queue.retry}
          onDiscard={queue.discard}
        />
      )}
      {!queue.stored && <p className="live-warning">{t('live.notStored')}</p>}
      <NoteComposer
        people={people}
        dm={dm}
        onNote={(payload, picture) => queue.add(payload, picture).then(() => undefined)}
      />
    </div>
  )
}
