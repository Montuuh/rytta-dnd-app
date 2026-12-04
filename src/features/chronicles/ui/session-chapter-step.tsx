import { useMemo } from 'react'
import { Checkbox, NumberInput, Stack, Text, TextInput } from '@mantine/core'
import { Flag, ImageIcon, Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { bookLimits } from '../domain/book'
import { plainNote, type LiveNote } from '../domain/live'
import { useLiveTools } from './live-context'
import './live.css'

export type ChapterStepDraft = { episode: number; title: string; skip: string[] }

/** The session's notes as one line each, for choosing what goes into the draft. */
function summary(
  note: LiveNote,
  name: (id: string) => string | null,
  t: (k: 'live.someone') => string,
) {
  const who = (id: string | null) => (id ? (name(id) ?? t('live.someone')) : t('live.someone'))
  if (note.kind === 'milestone') return `${who(note.person_id)}: ${note.body}`
  return plainNote(note.body, (id) => name(id) ?? t('live.someone'))
}

/**
 * RYT-218 (S8 A): the fourth step of the session close, Chapter: the episode, the title and the
 * notes that go into the draft. DM-only notes become DM notes in it.
 */
export function SessionChapterStep({
  draft,
  onDraft,
}: {
  draft: ChapterStepDraft
  onDraft: (draft: ChapterStepDraft) => void
}) {
  const { t, i18n } = useTranslation()
  const tools = useLiveTools()
  const people = useMemo(() => new Map((tools?.people ?? []).map((p) => [p.id, p.name])), [tools])
  const notes = tools?.live.data?.notes ?? []
  const name = (id: string) => people.get(id) ?? null
  const time = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' })
  return (
    <Stack>
      <div className="live-step-fields">
        <NumberInput
          label={t('live.episode')}
          min={1}
          hideControls
          inputMode="numeric"
          max={999}
          allowDecimal={false}
          allowNegative={false}
          clampBehavior="strict"
          value={draft.episode}
          onChange={(value) =>
            onDraft({ ...draft, episode: typeof value === 'number' ? value : draft.episode })
          }
        />
        <TextInput
          label={t('live.chapterTitle')}
          maxLength={bookLimits.title}
          value={draft.title}
          onChange={(event) => onDraft({ ...draft, title: event.currentTarget.value })}
        />
      </div>
      {notes.length ? (
        <Checkbox.Group
          label={t('live.notesIn')}
          value={notes.filter((n) => !draft.skip.includes(n.id)).map((n) => n.id)}
          onChange={(kept) =>
            onDraft({ ...draft, skip: notes.filter((n) => !kept.includes(n.id)).map((n) => n.id) })
          }
        >
          <ul className="live-picklist">
            {notes.map((note) => (
              <li key={note.id}>
                <Checkbox
                  value={note.id}
                  label={
                    <span className="live-pick">
                      <time dateTime={note.noted_at}>{time.format(new Date(note.noted_at))}</time>
                      <span>
                        <span className="live-pick-text user-copy">
                          {note.kind === 'milestone' && <Flag aria-hidden="true" />}
                          {note.kind === 'picture' && <ImageIcon aria-hidden="true" />}
                          {summary(note, name, t) || t('live.pictureOnly')}
                        </span>
                        <small>
                          <span className="user-copy">
                            {note.created_by?.name ?? t('live.someone')}
                          </span>
                          {note.dm_only && (
                            <>
                              {' · '}
                              <Lock aria-hidden="true" />
                              {t('live.becomesDmNote')}
                            </>
                          )}
                        </small>
                      </span>
                    </span>
                  }
                />
              </li>
            ))}
          </ul>
        </Checkbox.Group>
      ) : (
        <Text>{t('live.noNotes')}</Text>
      )}
      {notes.length > 0 && (
        <Text size="sm" c="dimmed">
          {t('live.keepsOpen')}
        </Text>
      )}
    </Stack>
  )
}
