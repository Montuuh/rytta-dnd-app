import { Button, Text, Title } from '@mantine/core'
import { Link as LinkIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Person } from '../domain/chronicle'
import { otherEnd, threadMoment, threadsOf } from '../domain/threads'
import { Monogram } from './monogram'
import { useMapView } from './thread-context'
import { KindMark } from './thread-look'
import { motiveText } from './thread-words'

/**
 * H9: the map as a list, one section per person and their threads at the chosen episode. It is
 * also how the map is edited with a keyboard or a screen reader.
 */
export function ThreadList({
  people,
  onConnect,
}: {
  people: Person[]
  onConnect: (person: Person) => void
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const shown = people.slice().sort((a, b) => a.name.localeCompare(b.name))
  const any = view.map.threads.some((thread) => threadMoment(thread, view.episode) !== 'later')
  return (
    <div className="thr-list" aria-label={t('threads.list.label')} role="region">
      {!any && <Text c="dimmed">{t('threads.list.empty')}</Text>}
      {shown.map((person) => {
        const threads = threadsOf(view.map, person.id, view.episode).filter(
          (thread) => threadMoment(thread, view.episode) !== 'later',
        )
        return (
          <section
            key={person.id}
            className="thr-list-person"
            aria-labelledby={`thr-list-${person.id}`}
          >
            <header className="thr-list-head">
              <Monogram person={person} />
              <Title order={2} id={`thr-list-${person.id}`} className="thr-list-name">
                <button
                  type="button"
                  className="thr-list-open user-copy"
                  onClick={() => view.open({ kind: 'person', id: person.id })}
                >
                  {person.name}
                </button>
              </Title>
              <Button
                variant="subtle"
                size="sm"
                leftSection={<LinkIcon size={16} aria-hidden="true" />}
                onClick={() => onConnect(person)}
              >
                {t('threads.person.connect')}
              </Button>
            </header>
            {threads.length > 0 && (
              <ul className="thr-lead-list">
                {threads.map((thread) => {
                  const kind = view.kinds.get(thread.kind_id)
                  const other = view.people.get(otherEnd(thread, person.id))
                  if (!kind || !other) return null
                  const ended = threadMoment(thread, view.episode) === 'ended'
                  const words = motiveText(t, thread)
                  return (
                    <li key={thread.id}>
                      <button
                        type="button"
                        className="thr-lead-row"
                        data-ended={ended || undefined}
                        onClick={() => view.open({ kind: 'thread', id: thread.id })}
                      >
                        <KindMark kind={kind} />
                        <span className="thr-lead-text">
                          <span className="user-copy">
                            {t('threads.thread.with', { kind: kind.name, name: other.name })}
                          </span>
                          {(words || ended) && (
                            <span className="chr-meta user-copy">
                              {ended
                                ? t('threads.thread.ended', { number: thread.until_episode })
                                : words}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
