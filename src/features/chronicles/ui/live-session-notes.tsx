import { useTranslation } from 'react-i18next'
import type { Person } from '../domain/chronicle'
import { useSessionNotes } from '../live-api'
import { NoteLog } from './live-log'

/** RYT-218 (S10 A): the notes a chapter was drafted from, folded under the page and read only. */
export function SessionNotes({
  chapterId,
  people,
  dm,
}: {
  chapterId: string
  people: ReadonlyMap<string, Person>
  dm: boolean
}) {
  const { t } = useTranslation()
  const query = useSessionNotes(chapterId)
  const notes = query.data?.notes ?? []
  if (!notes.length) return null
  return (
    <details className="live-sources">
      <summary>{t('live.sessionNotes', { count: notes.length })}</summary>
      <NoteLog notes={notes} people={people} me="" dm={dm} />
    </details>
  )
}
