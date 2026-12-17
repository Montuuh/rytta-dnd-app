import { useState, type CSSProperties } from 'react'
import { Button, Text, Title } from '@mantine/core'
import { ChevronDown, Link as LinkIcon, Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Person } from '../domain/chronicle'
import {
  otherEnd,
  personMatches,
  threadMoment,
  threadsOf,
  type Plot,
  type Thread,
} from '../domain/threads'
import { fold } from '../domain/chronicle'
import type { InheritedThread } from '../domain/factions'
import { Monogram } from './monogram'
import { inheritedAt, useMapView } from './thread-context'
import { KindMark } from './thread-look'
import { PlotList } from './thread-plots'
import { arrowGlyphs, motiveText } from './thread-words'

/**
 * One thread read in its own direction, "From → motive → To" (round nine, R4 A), whichever of
 * its two people the row sits under; that person's name reads quieter. A thread without a motive
 * names its kind in the middle, and only once.
 */
export function ThreadRow({ thread, self }: { thread: Thread; self: string }) {
  const { t } = useTranslation()
  const view = useMapView()
  const kind = view.kinds.get(thread.kind_id)
  const from = view.people.get(thread.from_person)
  const to = view.people.get(thread.to_person)
  if (!kind || !from || !to) return null
  const ended = threadMoment(thread, view.episode) === 'ended'
  const words = motiveText(t, thread)
  const arrow = arrowGlyphs[kind.arrow]
  const name = (person: Person) => (
    <span className="thr-lead-name" data-self={person.id === self || undefined}>
      {person.name}
    </span>
  )
  return (
    <button
      type="button"
      className="thr-lead-row"
      data-ended={ended || undefined}
      onClick={() => view.open({ kind: 'thread', id: thread.id })}
    >
      <KindMark kind={kind} />
      <span className="thr-lead-text">
        <span className="thr-lead-line user-copy">
          {name(from)}{' '}
          <span className="thr-lead-arrow" aria-hidden="true">
            {arrow}
          </span>{' '}
          <span className="thr-lead-motive" data-kind={!words || undefined}>
            {words || kind.name}
          </span>{' '}
          <span className="thr-lead-arrow" aria-hidden="true">
            {arrow}
          </span>{' '}
          {name(to)}
        </span>
        {(ended || words) && (
          <>
            {' '}
            <span className="chr-meta user-copy">
              {ended ? t('threads.thread.ended', { number: thread.until_episode }) : kind.name}
            </span>
          </>
        )}
      </span>
    </button>
  )
}

/**
 * ADR 068 decision 6: a thread a person receives through a faction, read as their own ("Evran →
 * Nos paga → Vakkrak"); it opens the faction's thread, and "by El grupo" opens the faction.
 */
export function InheritedRow({ piece }: { piece: InheritedThread }) {
  const { t } = useTranslation()
  const view = useMapView()
  const { thread } = piece
  const kind = view.kinds.get(thread.kind_id)
  const self = view.people.get(piece.person_id)
  const other = view.people.get(piece.other_id)
  const faction = view.people.get(piece.faction_id)
  if (!kind || !self || !other || !faction) return null
  const fromSelf = thread.from_person === piece.faction_id
  const [from, to] = fromSelf ? [self, other] : [other, self]
  const words = motiveText(t, thread)
  const arrow = arrowGlyphs[kind.arrow]
  const name = (person: Person) => (
    <span className="thr-lead-name" data-self={person.id === self.id || undefined}>
      {person.name}
    </span>
  )
  return (
    <div className="thr-lead-inherited">
      <button
        type="button"
        className="thr-lead-row"
        onClick={() => view.open({ kind: 'thread', id: thread.id })}
      >
        <KindMark kind={kind} />
        <span className="thr-lead-text">
          <span className="thr-lead-line user-copy">
            {name(from)}{' '}
            <span className="thr-lead-arrow" aria-hidden="true">
              {arrow}
            </span>{' '}
            <span className="thr-lead-motive" data-kind={!words || undefined}>
              {words || kind.name}
            </span>{' '}
            <span className="thr-lead-arrow" aria-hidden="true">
              {arrow}
            </span>{' '}
            {name(to)}
          </span>
        </span>
      </button>
      <span className="thr-lead-by-line">
        {words && <span className="chr-meta user-copy">{kind.name} · </span>}
        <button
          type="button"
          className="thr-lead-by"
          onClick={() => view.open({ kind: 'person', id: faction.id })}
        >
          {t('threads.faction.by', { name: faction.name })}
        </button>
      </span>
    </div>
  )
}

/** A person in the list: their name opens them, "N hilos" unfolds their threads (H5 A). */
function ListPerson({
  person,
  threads,
  open: startOpen,
  onConnect,
}: {
  person: Person
  threads: Thread[]
  open: boolean
  onConnect: (person: Person) => void
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const [open, setOpen] = useState(startOpen)
  const received = inheritedAt(view, person.id)
  const count = threads.length + received.length
  const listId = `thr-list-threads-${person.id}`
  return (
    <li className="thr-list-person">
      <div className="thr-list-head">
        <Monogram person={person} />
        <Title order={4} className="thr-list-name">
          <button
            type="button"
            className="thr-list-open user-copy"
            onClick={() => view.open({ kind: 'person', id: person.id })}
          >
            {person.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
            {person.name}
          </button>
        </Title>
        {count > 0 ? (
          <button
            type="button"
            className="thr-list-fold"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((o) => !o)}
          >
            {t('threads.kind.uses', { count })}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        ) : (
          <Button
            variant="subtle"
            size="sm"
            leftSection={<LinkIcon size={16} aria-hidden="true" />}
            onClick={() => onConnect(person)}
          >
            {t('threads.person.connect')}
          </Button>
        )}
      </div>
      {open && count > 0 && (
        <div id={listId} className="thr-list-threads">
          <ul className="thr-lead-list">
            {threads.map((thread) => (
              <li key={thread.id}>
                <ThreadRow thread={thread} self={person.id} />
              </li>
            ))}
            {received.map((piece) => (
              <li key={piece.key}>
                <InheritedRow piece={piece} />
              </li>
            ))}
          </ul>
          <Button
            variant="subtle"
            size="sm"
            leftSection={<LinkIcon size={16} aria-hidden="true" />}
            onClick={() => onConnect(person)}
          >
            {t('threads.person.connect')}
          </Button>
        </div>
      )}
    </li>
  )
}

/**
 * H9 and H5 A: the map as a list, by zone with the party first; each person folded to their
 * number of threads, then the open plots and the notes. The search filters it as it does the map.
 * It is also how the map is edited with a keyboard or a screen reader.
 */
export function ThreadList({
  people,
  plots,
  search,
  zoneOf,
  onConnect,
}: {
  people: Person[]
  plots: Plot[]
  search: string
  zoneOf: (personId: string) => string | null
  onConnect: (person: Person) => void
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const needle = fold(search.trim())
  const shown = people
    .filter((person) => !needle || personMatches(person, search))
    .sort((a, b) => a.name.localeCompare(b.name))
  const threadsFor = (person: Person) =>
    threadsOf(view.map, person.id, view.episode).filter(
      (thread) =>
        threadMoment(thread, view.episode) !== 'later' &&
        view.people.has(otherEnd(thread, person.id)),
    )
  const zones = view.map.zones
    .slice()
    .sort(
      (a, b) =>
        Number(b.id === view.partyZone) - Number(a.id === view.partyZone) || a.y - b.y || a.x - b.x,
    )
  const groups = [
    ...zones.map((zone) => ({
      id: zone.id,
      name: zone.name,
      colour: zone.colour,
      people: shown.filter((person) => zoneOf(person.id) === zone.id),
    })),
    {
      id: 'none',
      name: view.map.zones.length > 0 ? t('threads.list.noZone') : t('threads.list.everyone'),
      colour: null,
      people: shown.filter((person) => {
        const zone = zoneOf(person.id)
        return zone === null || !view.map.zones.some((z) => z.id === zone)
      }),
    },
  ].filter((group) => group.people.length > 0)
  const plotRows = plots.filter((plot) => !needle || fold(plot.body).includes(needle))
  const notes = view.map.stickies.filter(
    (sticky) =>
      (!sticky.person_id || view.people.has(sticky.person_id)) &&
      (!needle || fold(sticky.body).includes(needle)),
  )
  const any = view.map.threads.some((thread) => threadMoment(thread, view.episode) !== 'later')
  return (
    <div className="thr-list" aria-label={t('threads.list.label')} role="region">
      {!any && <Text c="dimmed">{t('threads.list.empty')}</Text>}
      {needle && groups.length === 0 && plotRows.length === 0 && notes.length === 0 && (
        <Text c="dimmed">{t('threads.list.none')}</Text>
      )}
      {groups.map((group) => (
        <section key={group.id} className="thr-list-zone" aria-labelledby={`thr-zone-${group.id}`}>
          <header
            className="thr-list-zone-head"
            style={group.colour ? ({ '--thr-zone': group.colour } as CSSProperties) : {}}
          >
            <Title order={3} id={`thr-zone-${group.id}`} className="thr-list-zone-name">
              {group.colour ? (
                <button
                  type="button"
                  className="thr-list-open user-copy"
                  onClick={() => view.open({ kind: 'zone', id: group.id })}
                >
                  {group.name}
                </button>
              ) : (
                group.name
              )}
            </Title>
            <span className="chr-meta">
              {t('threads.zone.people', { count: group.people.length })}
            </span>
          </header>
          <ul className="thr-list-people">
            {group.people.map((person) => (
              <ListPerson
                key={person.id}
                person={person}
                threads={threadsFor(person)}
                open={Boolean(needle)}
                onConnect={onConnect}
              />
            ))}
          </ul>
        </section>
      ))}
      {plotRows.length > 0 && (
        <section className="thr-list-zone" aria-labelledby="thr-list-plots">
          <header className="thr-list-zone-head">
            <Title order={3} id="thr-list-plots" className="thr-list-zone-name">
              {t('threads.layer.plots')}
            </Title>
          </header>
          <PlotList
            plots={plotRows}
            active={null}
            onPick={(plot) => view.open({ kind: 'plot', id: plot.id })}
          />
        </section>
      )}
      {notes.length > 0 && (
        <section className="thr-list-zone" aria-labelledby="thr-list-notes">
          <header className="thr-list-zone-head">
            <Title order={3} id="thr-list-notes" className="thr-list-zone-name">
              {t('threads.layer.notes')}
            </Title>
          </header>
          <ul className="thr-plots">
            {notes.map((sticky) => (
              <li key={sticky.id}>
                <button
                  type="button"
                  className="thr-plot-row"
                  onClick={() => view.open({ kind: 'sticky', id: sticky.id })}
                >
                  <span className="thr-plot-row-body user-copy">
                    {sticky.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
                    {sticky.body}
                  </span>
                  <span className="thr-plot-row-who user-copy">
                    {sticky.person_id
                      ? t('threads.note.on', { name: view.people.get(sticky.person_id)?.name })
                      : t('threads.note.loose')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
