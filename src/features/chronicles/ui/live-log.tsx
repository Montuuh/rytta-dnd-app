import { Fragment } from 'react'
import { ActionIcon, Button } from '@mantine/core'
import { Flag, Lock, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { QueuedNote } from '../data/live-queue'
import { notePieces, type LiveNote } from '../domain/live'
import type { Person } from '../domain/chronicle'
import { PictureImage } from './picture-thumb'

const timeOf = (iso: string, language: string) =>
  new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

/** A stored body with its mentions as names; one the reader cannot see reads as "someone". */
export function NoteText({ body, people }: { body: string; people: ReadonlyMap<string, Person> }) {
  const { t } = useTranslation()
  return (
    <>
      {notePieces(body).map((piece, i) =>
        'person' in piece ? (
          <span key={i} className="live-mention user-copy">
            {people.get(piece.person)?.name ?? t('live.someone')}
          </span>
        ) : (
          <Fragment key={i}>{piece.text}</Fragment>
        ),
      )}
    </>
  )
}

function Body({
  kind,
  body,
  person,
  people,
  picture,
}: {
  kind: LiveNote['kind']
  body: string
  person: string | null
  people: ReadonlyMap<string, Person>
  picture: LiveNote['picture'] | 'waiting'
}) {
  const { t } = useTranslation()
  if (kind === 'milestone')
    return (
      <span className="live-milestone">
        <Flag aria-hidden="true" />
        <span>
          {t('live.milestoneOf', { name: people.get(person ?? '')?.name ?? t('live.someone') })}{' '}
          <span className="user-copy">{body}</span>
        </span>
      </span>
    )
  if (kind === 'picture')
    return (
      <>
        {body && <span className="user-copy">{body}</span>}
        {picture === 'waiting' ? null : picture && !picture.removed_at ? (
          <PictureImage
            className="live-photo"
            path={picture.thumb_path}
            alt={picture.alt || body}
          />
        ) : (
          <span className="live-gone">{t('live.pictureGone')}</span>
        )}
      </>
    )
  return <NoteText body={body} people={people} />
}

/**
 * The notes of a session in the order they were taken: who and when, DM-only ones marked, and
 * the device's notes that wait to be sent at the end.
 */
export function NoteLog({
  notes,
  queued = [],
  people,
  me,
  dm,
  onDelete,
  onRetry,
  onDiscard,
  deleting,
}: {
  notes: LiveNote[]
  queued?: QueuedNote[]
  people: ReadonlyMap<string, Person>
  me: string
  dm: boolean
  onDelete?: (note: LiveNote) => void
  onRetry?: (id: string) => void
  onDiscard?: (id: string) => void
  deleting?: string | null
}) {
  const { t, i18n } = useTranslation()
  const sent = new Set(notes.map((n) => n.id))
  const waiting = queued.filter((q) => !sent.has(q.id))
  if (!notes.length && !waiting.length) return null
  return (
    <ol className="live-log">
      {notes.map((note) => {
        const author = note.created_by?.name ?? t('live.someone')
        const own = note.created_by?.id === me
        return (
          <li key={note.id} className={note.dm_only ? 'is-dm' : undefined}>
            <time dateTime={note.noted_at}>{timeOf(note.noted_at, i18n.language)}</time>
            <div className="live-entry">
              <span className="live-by">
                {note.dm_only && <Lock aria-hidden="true" />}
                <span className="user-copy">{author}</span>
                {note.dm_only && <span>{t('live.dmOnlyMark')}</span>}
              </span>
              <Body
                kind={note.kind}
                body={note.body}
                person={note.person_id}
                people={people}
                picture={note.picture}
              />
            </div>
            {onDelete && (own || dm) && (
              <ActionIcon
                variant="subtle"
                color="gray"
                size={44}
                className="live-delete"
                aria-label={t('live.delete', { time: timeOf(note.noted_at, i18n.language) })}
                loading={deleting === note.id}
                onClick={() => onDelete(note)}
              >
                <Trash2 size={18} aria-hidden="true" />
              </ActionIcon>
            )}
          </li>
        )
      })}
      {waiting.map((item) => (
        <li
          key={item.id}
          className={`is-waiting${item.payload.dm_only ? ' is-dm' : ''}${item.failed ? ' is-failed' : ''}`}
        >
          <time dateTime={item.payload.noted_at}>
            {timeOf(item.payload.noted_at, i18n.language)}
          </time>
          <div className="live-entry">
            <span className="live-by">
              {item.payload.dm_only && <Lock aria-hidden="true" />}
              <span>{item.failed ? t(`live.failed.${item.failed}`) : t('live.waiting')}</span>
            </span>
            <Body
              kind={item.payload.kind}
              body={item.payload.body}
              person={item.payload.person_id}
              people={people}
              picture="waiting"
            />
            {item.failed && (
              <span className="live-failed-acts">
                {item.failed === 'unavailable' || item.failed === 'quota' ? (
                  <Button variant="default" size="compact-md" onClick={() => onRetry?.(item.id)}>
                    {t('live.retry')}
                  </Button>
                ) : null}
                <Button variant="subtle" size="compact-md" onClick={() => onDiscard?.(item.id)}>
                  {t('live.discard')}
                </Button>
              </span>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}
