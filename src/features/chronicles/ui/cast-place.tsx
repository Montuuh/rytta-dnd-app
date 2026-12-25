import { useEffect, useRef, useState } from 'react'
import {
  ActionIcon,
  Button,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { ChevronDown, ChevronRight, Lock, Plus, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { EmptyPage } from '@/shared/ui/empty-page'
import { Drawer } from '@/shared/ui/overlays'
import { focusLost } from '@/shared/ui/focus-lost'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { keepingOverlays } from '@/shared/ui/use-back-to-close'
import { usePhone } from '@/shared/ui/use-viewport'
import {
  groupCast,
  groupNames,
  matchPerson,
  statusAt,
  type CastGroup,
  type Chronicle,
  type GroupField,
  type Person,
} from '../domain/chronicle'
import { factionsOf, groupByFaction, isFaction, membersAt } from '../domain/factions'
import { GroupMenu } from './cast-groups'
import { useMissingLink } from './missing-link'
import { EpisodeStepper } from './episode-stepper'
import { Monogram } from './monogram'
import { NewPerson } from './new-person'
import { PersonCard } from './person-card'
import { SheetHold, useSheetHolds } from './sheet-hold'
import { withoutParam } from './without-param'
import { factText } from './words'

type Grouping = GroupField

/** "New person", in the empty page or in the toolbar. */
const newPersonButton = () =>
  document.querySelector<HTMLElement>('.empty-page button') ??
  document.querySelector<HTMLElement>('.chr-toolbar-find button')

/** RYT-213: the cast, grouped by place or faction, at any moment of the story. */
export function CastPlace({
  chronicle,
  episode,
  latest,
  onEpisode,
}: {
  chronicle: Chronicle
  episode: number
  latest: number
  onEpisode: (episode: number) => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [grouping, setGrouping] = useState<Grouping>('place')
  const [showArchived, setShowArchived] = useState(false)
  // RYT-258: the first steps and "+" on the cover open New person here.
  const [creating, setCreating] = useState<string | null>(() => (params.has('new') ? '' : null))
  // Opened by the address, no button of this page gets the keyboard back when it is closed.
  const byAddress = useRef(params.has('new'))
  useEffect(() => {
    // The dialog is open by now: its place in the history stays, so Back closes it and then leaves.
    if (params.has('new'))
      keepingOverlays(() => setParams((now) => withoutParam(now, 'new'), { replace: true }))
  }, [params, setParams])
  // The phone's card closes to make room for New person: the place it starts in is kept here.
  const [presetFrom, setPresetFrom] = useState<Person | null>(null)
  const selectedId = params.get('person')
  const sheet = useSheetHolds()
  const selected = chronicle.people.find((person) => person.id === selectedId) ?? null
  useMissingLink('person', selectedId !== null && !selected, t('chronicles.link.person'))
  const select = (id: string | null, focusCard = false) => {
    const next = new URLSearchParams(params)
    if (id) next.set('person', id)
    else next.delete('person')
    // Another card in the open sheet keeps the sheet's place in the history (Back closes it).
    if (id) keepingOverlays(() => setParams(next, { replace: true }))
    else setParams(next, { replace: true })
    // m8: beside the list the card takes the focus, so the keyboard does not cross the list again.
    if (id && focusCard && !phone)
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          document.querySelector<HTMLElement>('.chr-layout > .chr-card')?.focus(),
        ),
      )
  }
  /** The faction a person (or the faction itself) stands for when a new person starts beside them. */
  const mainFaction = (person: Person) =>
    isFaction(person)
      ? person
      : chronicle.people.find(
          (p) => p.id === factionsOf(chronicle.memberships, person.id)[0]?.faction_id,
        )
  // Nobody to look for: the page is the invitation, with the archived people under it if there are any.
  const nobody = chronicle.people.every((person) => person.archived)
  const matches = chronicle.people
    .map((person) => ({ person, match: matchPerson(person, nobody ? '' : query) }))
    .filter((entry) => entry.match !== null)
  const aliasOf = new Map(matches.map(({ person, match }) => [person.id, match?.alias]))
  const active = matches.filter(({ person }) => !person.archived).map(({ person }) => person)
  const archived = matches.filter(({ person }) => person.archived).map(({ person }) => person)
  const names = groupNames(chronicle.people, 'place')
  // m9: a search opens the archived people it finds.
  const searching = !nobody && query.trim() !== ''
  // RYT-240: factions are cast entries listed apart; grouped by faction, people stand under the
  // factions that hold them at the episode being read.
  const activePeople = active.filter((person) => !isFaction(person))
  const shownFactions = new Set(active.filter(isFaction).map((f) => f.id))
  const groups: (CastGroup & { faction?: Person | null })[] =
    grouping === 'place'
      ? [
          // The factions first: a faction opened stays at hand above a long cast.
          ...(shownFactions.size > 0
            ? [
                {
                  key: '\u0000factions',
                  label: t('chronicles.factions'),
                  people: active.filter(isFaction).sort((a, b) => a.name.localeCompare(b.name)),
                },
              ]
            : []),
          ...groupCast(activePeople, 'place', t('chronicles.noPlace')),
        ]
      : groupByFaction(
          activePeople,
          chronicle.people.filter((p) => isFaction(p) && !p.archived),
          chronicle.memberships,
          episode,
          t('chronicles.noFaction'),
        ).filter(
          (group) =>
            group.people.length > 0 || (group.faction && shownFactions.has(group.faction.id)),
        )
  const membersNow = (faction: Person) =>
    membersAt(chronicle.memberships, faction.id, episode).length

  const row = (person: Person) => {
    const now = statusAt(person, episode)
    const alias = aliasOf.get(person.id)
    const line = alias
      ? t('chronicles.alsoKnown', { alias })
      : isFaction(person)
        ? t('chronicles.members.now', { count: membersNow(person), episode })
        : [now ? factText(t, now) : null, person.role].filter(Boolean).join(' · ')
    return (
      <li key={person.id}>
        <button
          type="button"
          className={`chr-row${now?.status === 'dead' ? ' is-dead' : ''}`}
          aria-current={person.id === selectedId ? 'true' : undefined}
          onClick={() => select(person.id, true)}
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

  const stepper = <EpisodeStepper episode={episode} latest={latest} onChange={onEpisode} whole />
  const card = selected ? (
    <PersonCard
      key={selected.id}
      person={selected}
      episode={episode}
      dm={chronicle.dm}
      onClose={phone ? () => select(null) : undefined}
      onOpen={(id) => select(id, true)}
      newHere={
        phone
          ? {
              group: grouping === 'faction' ? (mainFaction(selected)?.name ?? '') : selected.place,
              onClick: () => {
                setPresetFrom(selected)
                select(null)
                setCreating('')
              },
            }
          : undefined
      }
    />
  ) : null
  const presetPerson = presetFrom ?? selected

  return (
    <Stack gap="md">
      {nobody ? (
        stepper
      ) : (
        <div className="chr-toolbar">
          <div className="chr-toolbar-find">
            <TextInput
              className="chr-search"
              type="search"
              aria-label={t('chronicles.search')}
              placeholder={t('chronicles.searchPlaceholder')}
              leftSection={<Search size={16} aria-hidden="true" />}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
            {phone ? (
              <ActionIcon
                size={44}
                aria-label={t('chronicles.newPerson')}
                onClick={() => setCreating(query.trim())}
              >
                <Plus size={20} aria-hidden="true" />
              </ActionIcon>
            ) : (
              <Button
                className="chr-new"
                leftSection={<Plus size={18} aria-hidden="true" />}
                onClick={() => setCreating(query.trim())}
              >
                {t('chronicles.newPerson')}
              </Button>
            )}
          </div>
          {stepper}
          <SegmentedControl
            aria-label={t('chronicles.groupBy')}
            value={grouping}
            onChange={(value) => setGrouping(value as Grouping)}
            data={[
              { value: 'place', label: t('chronicles.group.place') },
              { value: 'faction', label: t('chronicles.group.faction') },
            ]}
          />
        </div>
      )}

      {nobody && (
        // m7: an empty cast says how to start, in place.
        <EmptyPage painting="empty-pages/cast" title={t('chronicles.empty')}>
          <Button
            leftSection={<Plus size={18} aria-hidden="true" />}
            onClick={() => setCreating('')}
          >
            {t('chronicles.newPerson')}
          </Button>
        </EmptyPage>
      )}
      {chronicle.people.length > 0 && (
        <div className="chr-layout" data-detail={card && !phone ? true : undefined}>
          <nav aria-label={t('chronicles.cast')} className="chr-list">
            {active.length === 0 && archived.length === 0 ? (
              <Stack gap="sm" align="flex-start">
                <Text>{t('chronicles.noMatch', { query: query.trim() })}</Text>
                <Button variant="light" onClick={() => setCreating(query.trim())}>
                  {t('chronicles.createNamed', { name: query.trim() })}
                </Button>
              </Stack>
            ) : null}
            {groups.map((group) => (
              <section key={group.key} aria-labelledby={`chr-group-${group.key}`}>
                <div className="chr-group-head" data-group={group.label}>
                  <Title order={2} id={`chr-group-${group.key}`} className="chr-group">
                    {group.faction ? (
                      <button
                        type="button"
                        className="chr-group-open user-copy"
                        aria-current={group.faction.id === selectedId ? 'true' : undefined}
                        onClick={() => select(group.faction!.id, true)}
                      >
                        {group.faction.dm_only && (
                          <Lock size={12} aria-label={t('chronicles.dmOnly')} />
                        )}
                        {group.label}
                      </button>
                    ) : (
                      <span className="user-copy">{group.label}</span>
                    )}
                    <span className="chr-count">{group.people.length}</span>
                  </Title>
                  {chronicle.dm && grouping === 'place' && group.people[0]?.place && (
                    <GroupMenu
                      field="place"
                      name={group.label}
                      spellings={
                        names.find((entry) => entry.name === group.label)?.spellings ?? [
                          group.label,
                        ]
                      }
                      others={names.filter((entry) => entry.name !== group.label)}
                    />
                  )}
                </div>
                <ul className="chr-rows">{group.people.map(row)}</ul>
              </section>
            ))}
            {archived.length > 0 && (
              <section>
                <button
                  type="button"
                  className="chr-archived-toggle"
                  aria-expanded={showArchived || searching}
                  aria-controls="chr-archived"
                  onClick={() => setShowArchived((open) => !open)}
                >
                  {showArchived || searching ? (
                    <ChevronDown size={16} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={16} aria-hidden="true" />
                  )}
                  {t('chronicles.archivedList', { count: archived.length })}
                </button>
                {(showArchived || searching) && (
                  <ul className="chr-rows" id="chr-archived">
                    {archived.sort((a, b) => a.name.localeCompare(b.name)).map(row)}
                  </ul>
                )}
              </section>
            )}
          </nav>
          {!phone &&
            (card ??
              (!nobody && (
                <Paper p="lg" className="chr-panel chr-placeholder">
                  <Text c="dimmed">{t('chronicles.pick')}</Text>
                </Paper>
              )))}
        </div>
      )}

      {phone && (
        <Drawer
          opened={card !== null}
          onClose={() => select(null)}
          closeOnEscape={!sheet.held}
          // The first person takes "New person" from the page to the toolbar.
          onExitTransitionEnd={() => {
            if (focusLost()) newPersonButton()?.focus()
          }}
          position="bottom"
          size="auto"
          aria-label={selected?.name ?? ''}
          withCloseButton={false}
          classNames={{ content: 'chr-sheet', body: 'chr-sheet-body' }}
        >
          <SheetHold.Provider value={sheet.hold}>{card}</SheetHold.Provider>
        </Drawer>
      )}

      <NewPerson
        initial={creating}
        episode={episode}
        preset={
          presetPerson
            ? {
                place: presetPerson.place,
                faction: mainFaction(presetPerson)?.name ?? '',
                field: grouping,
              }
            : null
        }
        onClose={() => {
          setCreating(null)
          if (byAddress.current) focusWhenReady(newPersonButton, { leaving: '[role="dialog"]' })
          byAddress.current = false
          // Cancelled from the phone card's menu: the card it came from opens again.
          if (presetFrom) select(presetFrom.id)
          setPresetFrom(null)
        }}
        onOpen={(id) => {
          setCreating(null)
          setPresetFrom(null)
          select(id, true)
        }}
        onCreated={(id) => {
          setCreating(null)
          setPresetFrom(null)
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
