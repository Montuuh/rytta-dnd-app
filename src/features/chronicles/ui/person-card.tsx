import { Fragment, useRef, useState, type ReactNode } from 'react'
import {
  ActionIcon,
  Button,
  Group,
  Menu,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
  VisuallyHidden,
} from '@mantine/core'
import {
  Archive,
  ArchiveRestore,
  Eye,
  History,
  Lock,
  LockOpen,
  MoreHorizontal,
  Pencil,
  Shapes,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useChronicleWrites, useGroupNames } from '../api'
import {
  factLimit,
  limits,
  maxAliases,
  noteLimit,
  personShapes,
  statusAt,
  type Fact,
  type Person,
  type PersonDraft,
} from '../domain/chronicle'
import { FactComposer } from './fact-composer'
import { FactionMembers, PersonFactions } from './memberships'
import { isFaction } from '../domain/factions'
import { useSaveFailed, useUndoNotice } from './feedback'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Modal } from '@/shared/ui/overlays'
import { useMenuEscape } from '@/shared/ui/use-menu-escape'
import { InlineField, InlineTags } from './inline-field'
import { PersonPictures, PortraitControl, PortraitGap } from './person-pictures'
import { PersonHistory } from './person-history'
import { useSecretDefault } from './secret-default'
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
  newHere,
  onOpen,
  colour,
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
  /** N1 on the phone, where the card covers the list: a new person in this one's place. */
  newHere?: { group: string; onClick: () => void }
  /** RYT-240: opens another entry (a member, a faction) where the card is shown. */
  onOpen?: (id: string) => void
  /** RYT-240: a faction's colour on the map, for its members' ruler. */
  colour?: string
}) {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const undoNotice = useUndoNotice()
  const cardMenu = useMenuEscape()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [lookOpen, setLookOpen] = useState(false)
  const [revealing, setRevealing] = useState(false)
  const [editing, setEditing] = useState<Fact | null>(null)
  // m1: what the quick line holds, handed to the whole composer and back on Cancel.
  const [quick, setQuick] = useState('')
  const [secret, setSecret] = useSecretDefault(dm)
  // M1 A: the whole composer opens on request («More», or a mention's action in the book).
  const [composing, setComposing] = useState<{ kind: Fact['kind']; body: string } | null>(
    compose ? { kind: compose.kind, body: '' } : null,
  )
  const [composeSeen, setComposeSeen] = useState(compose?.at ?? null)
  if (compose && compose.at !== composeSeen) {
    setComposeSeen(compose.at)
    setComposing({ kind: compose.kind, body: '' })
    setEditing(null)
  }
  const places = useGroupNames('place')
  const now = statusAt(person, episode)
  const cardRef = useRef<HTMLElement>(null)
  // Focus moves to what replaces a control that is gone: a menu, a closed composer, a removed fact.
  const focusLater = (selector: string) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => cardRef.current?.querySelector<HTMLElement>(selector)?.focus()),
    )

  // Saves queue per person and read the latest revision (two quick edits never collide). A
  // failure rejects, so the field that asked keeps what was typed (M1).
  const save = (patch: Partial<PersonDraft>) =>
    writes.patchPerson(person.id, patch).catch((error: unknown) => {
      failed(error)
      throw error
    })
  const quietly = (patch: Partial<PersonDraft>) => void save(patch).catch(() => undefined)
  const composeStatus = () => {
    setEditing(null)
    setComposing({ kind: 'status', body: '' })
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
      focusLater('.chr-life .chr-section-title')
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

  // M6: each row is one target across the card; the label taps the value's button.
  const row = (label: string, control: ReactNode) => (
    <div className="chr-field">
      <dt>{label}</dt>
      <dd>{control}</dd>
    </div>
  )
  const field = (key: 'role' | 'place' | 'played_by', label: string, empty: string) =>
    row(
      label,
      <InlineField
        label={label}
        value={person[key]}
        empty={empty}
        max={key === 'played_by' ? limits.playedBy : limits[key]}
        suggestions={key === 'place' ? places : undefined}
        onSave={(value) => save({ [key]: value })}
      />,
    )
  const facts = person.facts
    .slice()
    .sort((a, b) => a.from_episode - b.from_episode || (a.kind === 'status' ? -1 : 1))
  const later = facts.filter((fact) => fact.from_episode > episode).length
  const cut = facts.findIndex((fact) => fact.from_episode > episode)
  const adding = composing ? (
    <li className="chr-fact is-editing">
      <FactComposer
        key={`new:${composeSeen ?? 0}`}
        personId={person.id}
        episode={episode}
        dm={dm}
        editing={null}
        initialKind={composing.kind}
        initialBody={composing.body}
        initialSecret={secret}
        focusFirst
        cancellable
        onSaved={onFactSaved}
        onDone={(saved, typed) => {
          setComposing(null)
          // A new fact: focus its entry once the cast reloads (review n3).
          if (saved)
            focusWhenReady(
              () => cardRef.current?.querySelector<HTMLElement>(`[data-fact="${saved.id}"]`),
              { leaving: null },
            )
          else {
            // m1: Cancel hands what was typed back to the quick line.
            if (composing.kind === 'milestone' && typed) setQuick(typed)
            focusLater('.chr-quick input')
          }
        }}
      />
    </li>
  ) : (
    <QuickFact
      personId={person.id}
      episode={episode}
      dm={dm}
      body={quick}
      onBody={setQuick}
      secret={secret}
      onSecret={setSecret}
      onSaved={onFactSaved}
      onMore={() => {
        setEditing(null)
        setComposing({ kind: 'milestone', body: quick })
        setQuick('')
      }}
    />
  )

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
              {newHere && (
                <Menu.Item
                  leftSection={<UserPlus size={16} aria-hidden="true" />}
                  onClick={newHere.onClick}
                >
                  {newHere.group
                    ? t('chronicles.newPersonIn', { group: newHere.group })
                    : t('chronicles.newPerson')}
                </Menu.Item>
              )}
              {dm && (
                <Menu.Item
                  leftSection={
                    person.dm_only ? (
                      <Eye size={16} aria-hidden="true" />
                    ) : (
                      <Lock size={16} aria-hidden="true" />
                    )
                  }
                  // R3 A: hiding is one tap; showing asks, as the table cannot unsee it.
                  onClick={() => (person.dm_only ? setRevealing(true) : quietly({ dm_only: true }))}
                >
                  {person.dm_only ? t('chronicles.showToTable') : t('chronicles.hideFromTable')}
                </Menu.Item>
              )}
              <Menu.Item
                leftSection={<Shapes size={16} aria-hidden="true" />}
                onClick={() => setLookOpen(true)}
              >
                {t('threads.person.look')}
              </Menu.Item>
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

      {isFaction(person) && (
        <FactionMembers faction={person} episode={episode} colour={colour} onOpen={onOpen} />
      )}

      <PortraitGap person={person} />

      {person.archived && (
        <div className="chr-archived">
          <Text size="sm">{t('chronicles.archivedNote')}</Text>
          <Button variant="default" size="sm" onClick={() => void toggleArchive()}>
            {t('chronicles.unarchive')}
          </Button>
        </div>
      )}

      {/* m2: the status shown is where a new one is set, at the episode being read. */}
      <button
        type="button"
        className="chr-now"
        aria-label={t('chronicles.setStatus', {
          status: now ? factText(t, now) : t('chronicles.noStatus'),
          number: episode,
        })}
        onClick={composeStatus}
      >
        <span className="chr-now-when">
          {t('chronicles.episode.afterLong', { number: episode })}
        </span>
        <span className={`chr-now-status user-copy` + (now ? '' : ' is-none')}>
          {now ? factText(t, now) : t('chronicles.noStatus')}
        </span>
      </button>

      <section className="chr-life" aria-labelledby={`chr-life-${person.id}`}>
        <h3 id={`chr-life-${person.id}`} className="chr-section-title" tabIndex={-1}>
          <span>{t('chronicles.lifeLine')}</span>
          {later > 0 && (
            <span className="chr-meta">
              {t('chronicles.later', { count: later, number: episode })}
            </span>
          )}
        </h3>
        <ol className="chr-timeline">
          {facts.map((fact, index) => {
            const text = factText(t, fact)
            const ahead = fact.from_episode > episode
            // m3: what is added now belongs before the facts that come later.
            const before = index === cut ? adding : null
            if (editing?.id === fact.id)
              return (
                <Fragment key={fact.id}>
                  {before}
                  <li className="chr-fact is-editing">
                    <FactComposer
                      personId={person.id}
                      episode={episode}
                      dm={dm}
                      editing={fact}
                      onDone={() => {
                        setEditing(null)
                        focusLater(`[data-fact="${fact.id}"]`)
                      }}
                    />
                  </li>
                </Fragment>
              )
            return (
              <Fragment key={fact.id}>
                {before}
                <li
                  className={`chr-fact${ahead ? ' is-later' : ''}${index === cut ? ' is-cut' : ''}`}
                  data-cut={
                    index === cut ? t('chronicles.episode.after', { number: episode }) : undefined
                  }
                >
                  <span className="chr-fact-ep">
                    {t('chronicles.ep', { number: fact.from_episode })}
                  </span>
                  {/* F1 A: the line itself opens its editor where it stands. */}
                  <button
                    type="button"
                    className="chr-fact-body chr-fact-open"
                    data-fact={fact.id}
                    aria-label={t('chronicles.editFactNamed', { text })}
                    onClick={() => {
                      setComposing(null)
                      setEditing(fact)
                    }}
                  >
                    <span className={`user-copy chr-cert-${fact.certainty}`}>
                      {fact.dm_only && (
                        <Lock size={13} aria-hidden="true" className="chr-fact-lock" />
                      )}
                      {text}
                    </span>
                    <span className="chr-meta">
                      {fact.kind === 'status'
                        ? fact.until_episode
                          ? t('chronicles.until', { number: fact.until_episode })
                          : t('chronicles.kind.status')
                        : t('chronicles.kind.milestone')}
                      {fact.dm_only && <VisuallyHidden>{t('chronicles.dmOnly')}</VisuallyHidden>}
                    </span>
                  </button>
                  <FactMenu
                    text={text}
                    onEdit={() => {
                      setComposing(null)
                      setEditing(fact)
                    }}
                    onRemove={() => void remove(fact)}
                  />
                </li>
              </Fragment>
            )
          })}
          {cut === -1 && adding}
        </ol>
      </section>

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
        {row(
          t('chronicles.field.aliases'),
          <InlineTags
            label={t('chronicles.field.aliases')}
            value={person.aliases}
            empty={t('chronicles.empty.aliases')}
            max={maxAliases}
            maxLength={limits.alias}
            onSave={(aliases) => save({ aliases })}
          />,
        )}
        {field('place', t('chronicles.field.place'), t('chronicles.empty.place'))}
        {/* RYT-240: a person belongs to factions over episodes (ADR 068 decision 2). */}
        {!isFaction(person) &&
          row(
            t('chronicles.field.factions'),
            <PersonFactions person={person} episode={episode} onOpen={onOpen} />,
          )}
        {field('played_by', t('chronicles.field.playedBy'), t('chronicles.empty.playedBy'))}
        {row(
          t('chronicles.field.firstEpisode'),
          <InlineField
            label={t('chronicles.field.firstEpisode')}
            value={person.first_episode === null ? '' : String(person.first_episode)}
            empty={t('chronicles.empty.firstEpisode')}
            max={3}
            numeric
            onSave={(text) => {
              const number = text ? Number(text) : null
              if (number !== null && (number < 1 || number > 999)) return Promise.resolve()
              return save({ first_episode: number })
            }}
          />,
        )}
      </dl>

      <Modal
        opened={lookOpen}
        onClose={() => {
          setLookOpen(false)
          focusLater('.chr-card-menu')
        }}
        title={t('threads.person.lookTitle', { name: person.name })}
        centered
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      >
        <div className="chr-look">
          <SegmentedControl
            className="chr-look-shape"
            aria-label={t('threads.person.shape')}
            value={person.shape}
            onChange={(shape) => quietly({ shape: shape as Person['shape'] })}
            data={personShapes.map((shape) => ({
              value: shape,
              label: t(`threads.shape.${shape}`),
            }))}
          />
          <SegmentedControl
            className="chr-look-size"
            aria-label={t('threads.person.size')}
            value={String(person.size)}
            onChange={(size) => quietly({ size: Number(size) })}
            data={([1, 2, 3] as const).map((size) => ({
              value: String(size),
              label: t(`threads.size.${size}`),
            }))}
          />
        </div>
      </Modal>

      <Modal
        opened={revealing}
        onClose={() => setRevealing(false)}
        title={t('chronicles.reveal.title', { name: person.name })}
        centered
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      >
        <Stack gap="md">
          <Text>{t('chronicles.reveal.body')}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setRevealing(false)}>
              {t('chronicles.add.cancel')}
            </Button>
            <Button
              data-autofocus
              onClick={() => {
                setRevealing(false)
                quietly({ dm_only: false })
              }}
            >
              {t('chronicles.reveal.do')}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <PersonPictures person={person} dm={dm} />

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

/**
 * M1 A: one line in the life line: type what happened and Enter keeps it as a milestone of the
 * episode being read. «More» opens the whole composer with the text typed. R2 A: the DM sees and
 * sets, in one tap, whether it reaches the table.
 */
function QuickFact({
  personId,
  episode,
  dm,
  body,
  onBody,
  secret,
  onSecret,
  onSaved,
  onMore,
}: {
  personId: string
  episode: number
  dm: boolean
  body: string
  onBody: (body: string) => void
  secret: boolean
  onSecret: (secret: boolean) => void
  onSaved?: (fact: Fact) => void
  onMore: () => void
}) {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  // The id stays until the save lands, so a retried Enter never adds the milestone twice.
  const [id, setId] = useState(() => crypto.randomUUID())
  const keep = async () => {
    const text = body.trim()
    if (!text || writes.fact.isPending) return
    try {
      const saved = await writes.fact.mutateAsync({
        id,
        revision: null,
        draft: {
          person_id: personId,
          kind: 'milestone',
          status: null,
          body: text,
          certainty: 'confirmed',
          from_episode: episode,
          until_episode: null,
          dm_only: dm && secret,
        },
      })
      setId(crypto.randomUUID())
      onBody('')
      onSaved?.(saved)
    } catch (error) {
      failed(error)
    }
  }
  return (
    <li className="chr-fact is-new">
      <span className="chr-fact-ep" aria-hidden="true">
        {t('chronicles.ep', { number: episode })}
      </span>
      <TextInput
        className="chr-quick"
        aria-label={
          dm && secret
            ? t('chronicles.quick.labelSecret', { number: episode })
            : t('chronicles.quick.label', { number: episode })
        }
        placeholder={t('chronicles.quick.placeholder')}
        value={body}
        maxLength={factLimit}
        enterKeyHint="done"
        aria-busy={writes.fact.isPending || undefined}
        // Escape clears what was typed here; the card around it stays open.
        data-mantine-stop-propagation={body ? true : undefined}
        onChange={(event) => onBody(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            void keep()
          } else if (event.key === 'Escape' && body) {
            event.preventDefault()
            event.stopPropagation()
            onBody('')
          }
        }}
      />
      {dm && (
        <ActionIcon
          variant={secret ? 'light' : 'subtle'}
          color={secret ? undefined : 'gray'}
          size={44}
          className="chr-quick-secret"
          aria-pressed={secret}
          aria-label={t('chronicles.quick.secret')}
          title={secret ? t('chronicles.dmOnly') : t('chronicles.quick.public')}
          onClick={() => onSecret(!secret)}
        >
          {secret ? (
            <Lock size={18} aria-hidden="true" />
          ) : (
            <LockOpen size={18} aria-hidden="true" />
          )}
        </ActionIcon>
      )}
      <Button
        variant="subtle"
        className="chr-quick-more"
        aria-label={t('chronicles.quick.moreLabel')}
        onClick={onMore}
      >
        {t('chronicles.quick.more')}
      </Button>
    </li>
  )
}

/**
 * The DM's private note on a person; saved when the field is left, and only if it was edited
 * (B1). While untouched it follows the stored note; a newer note from another device is never
 * overwritten without the DM choosing.
 */
function DmNote({ person }: { person: Person }) {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const stored = person.note ?? ''
  const [body, setBody] = useState(stored)
  // The stored note the draft started from: a different one means someone else saved meanwhile.
  const [base, setBase] = useState(stored)
  const [dirty, setDirty] = useState(false)
  const [saved, setSaved] = useState(false)
  if (!dirty && stored !== base) {
    setBase(stored)
    setBody(stored)
  }
  const clash = dirty && stored !== base
  const keep = async (force = false) => {
    if (!dirty) return
    if (clash && !force) return
    try {
      await writes.note.mutateAsync({ id: person.id, body: body.trim() })
      setBase(body.trim())
      setDirty(false)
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
          setDirty(true)
          setSaved(false)
        }}
        onBlur={() => void keep()}
      />
      {clash && (
        <div className="chr-note-clash" role="alert">
          <Text size="sm">{t('chronicles.noteClash')}</Text>
          <Text size="sm" className="user-copy chr-note-theirs">
            {stored || t('chronicles.noteEmpty')}
          </Text>
          <Group gap="xs">
            <Button size="sm" variant="default" onClick={() => void keep(true)}>
              {t('chronicles.noteKeepMine')}
            </Button>
            <Button
              size="sm"
              variant="default"
              onClick={() => {
                setBody(stored)
                setBase(stored)
                setDirty(false)
              }}
            >
              {t('chronicles.noteUseTheirs')}
            </Button>
          </Group>
        </div>
      )}
    </section>
  )
}

/** A life line entry's actions. Both move focus themselves: to the composer, or to the life line. */
function FactMenu({
  text,
  onEdit,
  onRemove,
}: {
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
