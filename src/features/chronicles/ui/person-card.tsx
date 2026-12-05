import { useRef, useState, type ReactNode } from 'react'
import { ActionIcon, Button, Menu, Text, Textarea, Title } from '@mantine/core'
import {
  Archive,
  ArchiveRestore,
  Eye,
  History,
  Lock,
  MoreHorizontal,
  Pencil,
  Trash2,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useChronicleWrites } from '../api'
import {
  limits,
  noteLimit,
  parseAliases,
  personDraft,
  statusAt,
  type Fact,
  type Person,
  type PersonDraft,
} from '../domain/chronicle'
import { FactComposer } from './fact-composer'
import { useSaveFailed, useUndoNotice } from './feedback'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { useMenuEscape } from '@/shared/ui/use-menu-escape'
import { InlineField } from './inline-field'
import { PersonPictures, PortraitControl, PortraitGap } from './person-pictures'
import { PersonHistory } from './person-history'
import { factText } from './words'

/** One person of the cast: who they are, what holds after the chosen episode, and their life line. */
export function PersonCard({
  person,
  episode,
  dm,
  onClose,
  lead,
  compose,
  onFactSaved,
}: {
  person: Person
  episode: number
  dm: boolean
  /** On the phone the card is a sheet and closes from its own header. */
  onClose?: () => void
  /** RYT-214 H6: on the map the card opens with the person's threads and their look. */
  lead?: ReactNode
  /** RYT-217: a mention's action opens the composer on a status or a milestone (`at` re-opens it). */
  compose?: { kind: 'status' | 'milestone'; at: number } | null
  /** RYT-217: the book offers Undo for what it adds to the life line. */
  onFactSaved?: (fact: Fact) => void
}) {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const undoNotice = useUndoNotice()
  const cardMenu = useMenuEscape()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [editing, setEditing] = useState<Fact | null>(null)
  const now = statusAt(person, episode)
  const cardRef = useRef<HTMLElement>(null)
  // Focus moves to what replaces a control that is gone: a menu, a closed composer, a removed fact.
  const focusLater = (selector: string) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => cardRef.current?.querySelector<HTMLElement>(selector)?.focus()),
    )

  const save = async (patch: Partial<PersonDraft>) => {
    try {
      await writes.person.mutateAsync({
        id: person.id,
        revision: person.revision,
        draft: { ...personDraft(person), ...patch },
      })
    } catch (error) {
      failed(error)
    }
  }
  const archive = async (archived: boolean, revision = person.revision) => {
    const saved = await writes.archive.mutateAsync({ id: person.id, revision, archived })
    return saved
  }
  const toggleArchive = async () => {
    try {
      const saved = await archive(!person.archived)
      if (saved.archived)
        undoNotice(t('chronicles.archivedDone', { name: person.name }), async () => {
          await archive(false, saved.revision).catch(failed)
        })
    } catch (error) {
      failed(error)
    }
  }
  const remove = async (fact: Fact) => {
    try {
      await writes.removeFact.mutateAsync(fact)
      focusLater('.chr-section-title')
      undoNotice(t('chronicles.removedDone'), async () => {
        await writes.fact
          .mutateAsync({
            id: fact.id,
            revision: null,
            draft: {
              person_id: fact.person_id,
              kind: fact.kind,
              status: fact.status,
              body: fact.body,
              certainty: fact.certainty,
              from_episode: fact.from_episode,
              until_episode: fact.until_episode,
              dm_only: fact.dm_only,
            },
          })
          .catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }

  const field = (key: 'role' | 'place' | 'faction' | 'played_by', label: string, empty: string) => (
    <>
      <dt>{label}</dt>
      <dd>
        <InlineField
          label={label}
          value={person[key]}
          empty={empty}
          max={key === 'played_by' ? limits.playedBy : limits[key]}
          onSave={(value) => save({ [key]: value })}
        />
      </dd>
    </>
  )
  const facts = person.facts
    .slice()
    .sort((a, b) => a.from_episode - b.from_episode || (a.kind === 'status' ? -1 : 1))
  const later = facts.filter((fact) => fact.from_episode > episode).length
  const cut = facts.findIndex((fact) => fact.from_episode > episode)

  return (
    <article className="chr-card" aria-label={person.name} ref={cardRef} tabIndex={-1}>
      <header className="chr-who">
        <PortraitControl person={person} dm={dm} episode={episode} />
        <div className="chr-who-text">
          <Title order={2} id={`chr-name-${person.id}`} className="chr-name">
            <InlineField
              label={t('chronicles.field.name')}
              value={person.name}
              empty={person.name}
              max={limits.name}
              required
              bare
              className="chr-name-field"
              onSave={(name) => save({ name })}
            />
          </Title>
          {person.dm_only && (
            <span className="chr-secret-mark">
              <Lock size={14} aria-hidden="true" /> {t('chronicles.dmOnly')}
            </span>
          )}
        </div>
        <div className="chr-who-actions">
          <Menu position="bottom-end" withinPortal {...cardMenu.menu}>
            <Menu.Target>
              <ActionIcon
                {...cardMenu.target}
                variant="default"
                size={44}
                className="chr-card-menu"
                aria-label={t('chronicles.menu', { name: person.name })}
              >
                <MoreHorizontal size={20} aria-hidden="true" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<History size={16} aria-hidden="true" />}
                onClick={() => setHistoryOpen(true)}
              >
                {t('chronicles.history')}
              </Menu.Item>
              {dm && (
                <Menu.Item
                  leftSection={
                    person.dm_only ? (
                      <Eye size={16} aria-hidden="true" />
                    ) : (
                      <Lock size={16} aria-hidden="true" />
                    )
                  }
                  onClick={() => void save({ dm_only: !person.dm_only })}
                >
                  {person.dm_only ? t('chronicles.showToTable') : t('chronicles.hideFromTable')}
                </Menu.Item>
              )}
              <Menu.Item
                leftSection={
                  person.archived ? (
                    <ArchiveRestore size={16} aria-hidden="true" />
                  ) : (
                    <Archive size={16} aria-hidden="true" />
                  )
                }
                onClick={() => void toggleArchive()}
              >
                {person.archived ? t('chronicles.unarchive') : t('chronicles.archive')}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          {onClose && (
            <ActionIcon
              variant="subtle"
              color="gray"
              size={44}
              aria-label={t('common.close')}
              onClick={onClose}
            >
              <X size={22} aria-hidden="true" />
            </ActionIcon>
          )}
        </div>
      </header>

      {lead}

      <PortraitGap person={person} />

      {person.archived && (
        <div className="chr-archived">
          <Text size="sm">{t('chronicles.archivedNote')}</Text>
          <Button variant="default" size="sm" onClick={() => void toggleArchive()}>
            {t('chronicles.unarchive')}
          </Button>
        </div>
      )}

      <p className="chr-now">
        <span className="chr-now-when">
          {t('chronicles.episode.afterLong', { number: episode })}
        </span>
        <span className={`chr-now-status user-copy` + (now ? '' : ' is-none')}>
          {now ? factText(t, now) : t('chronicles.noStatus')}
        </span>
      </p>

      <div className="chr-description">
        <InlineField
          label={t('chronicles.field.description')}
          value={person.description}
          empty={t('chronicles.empty.description')}
          max={limits.description}
          multiline
          onSave={(description) => save({ description })}
        />
      </div>

      <dl className="chr-fields">
        {field('role', t('chronicles.field.role'), t('chronicles.empty.role'))}
        <dt>{t('chronicles.field.aliases')}</dt>
        <dd>
          <InlineField
            label={t('chronicles.field.aliases')}
            value={person.aliases.join(', ')}
            empty={t('chronicles.empty.aliases')}
            max={8 * (limits.alias + 2)}
            onSave={(text) => save({ aliases: parseAliases(text) })}
          />
        </dd>
        {field('place', t('chronicles.field.place'), t('chronicles.empty.place'))}
        {field('faction', t('chronicles.field.faction'), t('chronicles.empty.faction'))}
        {field('played_by', t('chronicles.field.playedBy'), t('chronicles.empty.playedBy'))}
      </dl>

      <section className="chr-life" aria-labelledby={`chr-life-${person.id}`}>
        <h3 id={`chr-life-${person.id}`} className="chr-section-title" tabIndex={-1}>
          <span>{t('chronicles.lifeLine')}</span>
          {later > 0 && (
            <span className="chr-meta">
              {t('chronicles.later', { count: later, number: episode })}
            </span>
          )}
        </h3>
        {facts.length === 0 ? (
          <Text c="dimmed">{t('chronicles.lifeEmpty')}</Text>
        ) : (
          <ol className="chr-timeline">
            {facts.map((fact, index) => {
              const text = factText(t, fact)
              return (
                <li
                  key={fact.id}
                  className={`chr-fact${fact.from_episode > episode ? ' is-later' : ''}${index === cut ? ' is-cut' : ''}`}
                  data-cut={
                    index === cut ? t('chronicles.episode.after', { number: episode }) : undefined
                  }
                >
                  <span className="chr-fact-ep">
                    {t('chronicles.ep', { number: fact.from_episode })}
                  </span>
                  <span className="chr-fact-body">
                    <span className={`user-copy chr-cert-${fact.certainty}`}>{text}</span>
                    <span className="chr-meta">
                      {fact.kind === 'status'
                        ? fact.until_episode
                          ? t('chronicles.until', { number: fact.until_episode })
                          : t('chronicles.kind.status')
                        : t('chronicles.kind.milestone')}
                      {fact.dm_only && ` · ${t('chronicles.dmOnly')}`}
                      {fact.updated_by?.name && ` · ${fact.updated_by.name}`}
                    </span>
                  </span>
                  <FactMenu
                    fact={fact}
                    text={text}
                    onEdit={() => setEditing(fact)}
                    onRemove={() => void remove(fact)}
                  />
                </li>
              )
            })}
          </ol>
        )}
      </section>

      <PersonPictures person={person} dm={dm} />

      <FactComposer
        key={editing?.id ?? `new:${compose?.at ?? 0}`}
        personId={person.id}
        episode={episode}
        dm={dm}
        editing={editing}
        initialKind={compose?.kind}
        focusFirst={!editing && !!compose}
        onSaved={editing ? undefined : onFactSaved}
        onDone={(saved) => {
          if (editing) focusLater(`[data-fact="${editing.id}"]`)
          // A new fact: focus its entry in the life line once the cast reloads (review n3).
          else if (saved)
            focusWhenReady(
              () => cardRef.current?.querySelector<HTMLElement>(`[data-fact="${saved.id}"]`),
              { leaving: null },
            )
          setEditing(null)
        }}
      />

      {dm && <DmNote key={person.id} person={person} />}

      <PersonHistory
        person={person}
        opened={historyOpen}
        onClose={() => {
          setHistoryOpen(false)
          focusLater('.chr-card-menu')
        }}
      />
    </article>
  )
}

/** The DM's private note on a person; saved when the field is left. */
function DmNote({ person }: { person: Person }) {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const [body, setBody] = useState(person.note ?? '')
  const [saved, setSaved] = useState(false)
  const keep = async () => {
    if (body.trim() === (person.note ?? '')) return
    try {
      await writes.note.mutateAsync({ id: person.id, body: body.trim() })
      setSaved(true)
    } catch (error) {
      failed(error)
    }
  }
  return (
    <section className="chr-note" aria-labelledby={`chr-note-${person.id}`}>
      <h3 id={`chr-note-${person.id}`} className="chr-section-title">
        <span>
          <Lock size={14} aria-hidden="true" /> {t('chronicles.note')}
        </span>
        <span className="chr-meta" aria-live="polite">
          {writes.note.isPending
            ? t('chronicles.noteSaving')
            : saved
              ? t('chronicles.noteSaved')
              : t('chronicles.noteHint')}
        </span>
      </h3>
      <Textarea
        aria-labelledby={`chr-note-${person.id}`}
        autosize
        minRows={3}
        maxLength={noteLimit}
        value={body}
        onChange={(event) => {
          setBody(event.currentTarget.value)
          setSaved(false)
        }}
        onBlur={() => void keep()}
      />
    </section>
  )
}

/** A life line entry's actions. Both move focus themselves: to the composer, or to the life line. */
function FactMenu({
  fact,
  text,
  onEdit,
  onRemove,
}: {
  fact: Fact
  text: string
  onEdit: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const escape = useMenuEscape()
  return (
    <Menu position="bottom-end" withinPortal returnFocus={false} {...escape.menu}>
      <Menu.Target>
        <ActionIcon
          {...escape.target}
          variant="subtle"
          color="gray"
          size={44}
          data-fact={fact.id}
          aria-label={t('chronicles.factMenu', { text })}
        >
          <MoreHorizontal size={18} aria-hidden="true" />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<Pencil size={16} aria-hidden="true" />} onClick={onEdit}>
          {t('chronicles.editFact')}
        </Menu.Item>
        <Menu.Item
          color="red"
          leftSection={<Trash2 size={16} aria-hidden="true" />}
          onClick={onRemove}
        >
          {t('chronicles.removeFact')}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}
