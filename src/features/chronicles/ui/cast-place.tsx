import { useState } from 'react'
import {
  ActionIcon,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { ChevronDown, ChevronLeft, ChevronRight, Lock, Plus, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { useChronicleWrites } from '../api'
import {
  groupCast,
  latestEpisode,
  limits,
  matchPerson,
  newPerson,
  statusAt,
  type Chronicle,
  type Person,
} from '../domain/chronicle'
import { useSaveFailed } from './feedback'
import { Monogram } from './monogram'
import { PersonCard } from './person-card'
import { factText } from './words'

type Grouping = 'place' | 'faction'

/** RYT-213: the cast, grouped by place or faction, at any moment of the story. */
export function CastPlace({ chronicle }: { chronicle: Chronicle }) {
  const { t } = useTranslation()
  const phone = usePhone()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [grouping, setGrouping] = useState<Grouping>('place')
  const [picked, setPicked] = useState<number | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [creating, setCreating] = useState<string | null>(null)
  const latest = latestEpisode(chronicle)
  const episode = Math.min(picked ?? latest, latest)
  const selectedId = params.get('person')
  const selected = chronicle.people.find((person) => person.id === selectedId) ?? null
  const select = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set('person', id)
    else next.delete('person')
    setParams(next, { replace: true })
  }

  const matches = chronicle.people
    .map((person) => ({ person, match: matchPerson(person, query) }))
    .filter((entry) => entry.match !== null)
  const aliasOf = new Map(matches.map(({ person, match }) => [person.id, match?.alias]))
  const active = matches.filter(({ person }) => !person.archived).map(({ person }) => person)
  const archived = matches.filter(({ person }) => person.archived).map(({ person }) => person)
  const groups = groupCast(
    active,
    grouping,
    grouping === 'place' ? t('chronicles.noPlace') : t('chronicles.noFaction'),
  )

  const row = (person: Person) => {
    const now = statusAt(person, episode)
    const alias = aliasOf.get(person.id)
    const line = alias
      ? t('chronicles.alsoKnown', { alias })
      : [now ? factText(t, now) : null, person.role].filter(Boolean).join(' · ')
    return (
      <li key={person.id}>
        <button
          type="button"
          className={`chr-row${now?.status === 'dead' ? ' is-dead' : ''}`}
          aria-current={person.id === selectedId ? 'true' : undefined}
          onClick={() => select(person.id)}
        >
          <Monogram person={person} />
          <span className="chr-row-text">
            <span className="chr-row-name user-copy">
              {person.name}
              {person.dm_only && (
                <span className="chr-secret-mark">
                  <Lock size={12} aria-hidden="true" /> {t('chronicles.dmOnly')}
                </span>
              )}
            </span>
            {line && <span className="chr-row-line user-copy">{line}</span>}
          </span>
        </button>
      </li>
    )
  }

  const card = selected ? (
    <PersonCard
      key={selected.id}
      person={selected}
      episode={episode}
      dm={chronicle.dm}
      onClose={phone ? () => select(null) : undefined}
    />
  ) : null

  return (
    <Stack gap="md">
      <div className="chr-toolbar">
        <TextInput
          className="chr-search"
          type="search"
          aria-label={t('chronicles.search')}
          placeholder={t('chronicles.searchPlaceholder')}
          leftSection={<Search size={16} aria-hidden="true" />}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <SegmentedControl
          aria-label={t('chronicles.groupBy')}
          value={grouping}
          onChange={(value) => setGrouping(value as Grouping)}
          data={[
            { value: 'place', label: t('chronicles.group.place') },
            { value: 'faction', label: t('chronicles.group.faction') },
          ]}
        />
        <div className="chr-stepper" role="group" aria-label={t('chronicles.episode.label')}>
          <ActionIcon
            variant="subtle"
            size={44}
            aria-label={t('chronicles.episode.previous')}
            disabled={episode <= 1}
            onClick={() => setPicked(Math.max(1, episode - 1))}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </ActionIcon>
          <output aria-live="polite" className="chr-stepper-value">
            {t('chronicles.episode.after', { number: episode })}
          </output>
          <ActionIcon
            variant="subtle"
            size={44}
            aria-label={t('chronicles.episode.next')}
            disabled={episode >= latest}
            onClick={() => setPicked(Math.min(latest, episode + 1))}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </ActionIcon>
        </div>
        <Button
          className="chr-new"
          leftSection={<Plus size={18} aria-hidden="true" />}
          onClick={() => setCreating(query.trim())}
        >
          {t('chronicles.newPerson')}
        </Button>
      </div>

      <div className="chr-layout" data-detail={card && !phone ? true : undefined}>
        <nav aria-label={t('chronicles.cast')} className="chr-list">
          {chronicle.people.length === 0 ? (
            <Text c="dimmed">{t('chronicles.empty')}</Text>
          ) : active.length === 0 && archived.length === 0 ? (
            <Stack gap="sm" align="flex-start">
              <Text>{t('chronicles.noMatch', { query: query.trim() })}</Text>
              <Button variant="light" onClick={() => setCreating(query.trim())}>
                {t('chronicles.createNamed', { name: query.trim() })}
              </Button>
            </Stack>
          ) : null}
          {groups.map((group) => (
            <section key={group.key} aria-labelledby={`chr-group-${group.key}`}>
              <Title order={2} id={`chr-group-${group.key}`} className="chr-group">
                <span className="user-copy">{group.label}</span>
                <span className="chr-count">{group.people.length}</span>
              </Title>
              <ul className="chr-rows">{group.people.map(row)}</ul>
            </section>
          ))}
          {archived.length > 0 && (
            <section>
              <button
                type="button"
                className="chr-archived-toggle"
                aria-expanded={showArchived}
                aria-controls="chr-archived"
                onClick={() => setShowArchived((open) => !open)}
              >
                {showArchived ? (
                  <ChevronDown size={16} aria-hidden="true" />
                ) : (
                  <ChevronRight size={16} aria-hidden="true" />
                )}
                {t('chronicles.archivedList', { count: archived.length })}
              </button>
              {showArchived && (
                <ul className="chr-rows" id="chr-archived">
                  {archived.sort((a, b) => a.name.localeCompare(b.name)).map(row)}
                </ul>
              )}
            </section>
          )}
        </nav>
        {!phone &&
          (card ??
            (chronicle.people.length > 0 && (
              <Paper p="lg" className="chr-panel chr-placeholder">
                <Text c="dimmed">{t('chronicles.pick')}</Text>
              </Paper>
            )))}
      </div>

      {phone && (
        <Drawer
          opened={card !== null}
          onClose={() => select(null)}
          position="bottom"
          size="auto"
          aria-label={selected?.name ?? ''}
          withCloseButton={false}
          classNames={{ content: 'chr-sheet', body: 'chr-sheet-body' }}
        >
          {card}
        </Drawer>
      )}

      <NewPerson
        initial={creating}
        onClose={() => setCreating(null)}
        onCreated={(id) => {
          setCreating(null)
          setQuery('')
          select(id)
          // The new card takes the focus once the dialog has closed (the phone sheet traps its own).
          if (!phone)
            window.setTimeout(
              () => document.querySelector<HTMLElement>('.chr-layout > .chr-card')?.focus(),
              300,
            )
        }}
      />
    </Stack>
  )
}

/** Names a new person; the rest is written on their card. */
function NewPerson({
  initial,
  onClose,
  onCreated,
}: {
  initial: string | null
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const [id, setId] = useState(() => crypto.randomUUID())
  const [name, setName] = useState('')
  const [shown, setShown] = useState<string | null>(null)
  // Each opening starts from what was searched.
  if (initial !== shown) {
    setShown(initial)
    if (initial !== null) setName(initial)
  }
  const create = async () => {
    const value = name.trim()
    if (!value) return
    try {
      await writes.person.mutateAsync({ id, revision: null, draft: newPerson(value) })
      onCreated(id)
      setId(crypto.randomUUID())
    } catch (error) {
      failed(error)
    }
  }
  return (
    <Modal
      opened={initial !== null}
      onClose={onClose}
      title={t('chronicles.newPerson')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void create()
        }}
      >
        <Stack gap="md">
          <TextInput
            label={t('chronicles.newPersonName')}
            value={name}
            maxLength={limits.name}
            required
            data-autofocus
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button type="submit" loading={writes.person.isPending} disabled={!name.trim()}>
              {t('chronicles.create')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
