import { useState, type CSSProperties, type ReactNode } from 'react'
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
import { byHome, partyFaction } from '../domain/around'
import { looseAreaId, type Home, type MemberState } from '../domain/faction-map'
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

/** A person in the list: their name opens them, and each of their threads reads on a line (H6 A). */
function ListPerson({
  person,
  threads,
  received,
  told,
  at,
  onConnect,
}: {
  person: Person
  threads: Thread[]
  received: InheritedThread[]
  /** What reaches them through the faction they stand under, which reads it in full just above. */
  told: { faction: Person; count: number } | null
  /** How they stand with the faction they are listed under. */
  at: MemberState | null
  onConnect: (person: Person) => void
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const count = threads.length + received.length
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
          {at && at.state !== 'in' && (
            <span className="chr-meta thr-list-away">
              {at.state === 'left'
                ? t('threads.faction.left', { episode: at.until })
                : t('threads.faction.later', { episode: at.from })}
            </span>
          )}
        </Title>
        <Button
          variant="subtle"
          size="sm"
          leftSection={<LinkIcon size={16} aria-hidden="true" />}
          onClick={() => onConnect(person)}
        >
          {t('threads.person.connect')}
        </Button>
      </div>
      {(count > 0 || told) && (
        <ul className="thr-lead-list thr-list-threads">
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
          {told && (
            <li>
              <button
                type="button"
                className="thr-list-by user-copy"
                onClick={() => view.open({ kind: 'person', id: told.faction.id })}
              >
                {t('threads.list.byFaction', { count: told.count, name: told.faction.name })}
              </button>
            </li>
          )}
        </ul>
      )}
    </li>
  )
}

/** A part of the list: its heading folds it, with how much it holds. */
function ListPart({
  id,
  title,
  count,
  colour,
  open,
  onToggle,
  children,
}: {
  id: string
  title: string
  count: string
  colour?: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <section
      className="thr-list-part"
      style={colour ? ({ '--thr-zone': colour } as CSSProperties) : undefined}
    >
      <Title order={3} className="thr-list-part-name">
        <button
          type="button"
          className="thr-list-fold"
          aria-expanded={open}
          aria-controls={`thr-part-${id}`}
          onClick={onToggle}
        >
          <span className="user-copy">{title}</span> <span className="chr-meta">{count}</span>
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      </Title>
      <div id={`thr-part-${id}`} hidden={!open}>
        {open && children}
      </div>
    </section>
  )
}

/**
 * H9: the map as a list. RYT-274, H6 A: by faction, the party open with every relation read at
 * once and the rest folded to a row each; then the loose ends and the notes. The search and the
 * episode's news open what they find. It is also how the map is edited with a keyboard or a screen
 * reader.
 */
export function ThreadList({
  people,
  plots,
  party,
  homes,
  asked,
  search,
  only,
  onConnect,
  onResolve,
}: {
  people: Person[]
  plots: Plot[]
  party: ReadonlySet<string>
  /** The faction whose frame each person stands in, as on the map. */
  homes: ReadonlyMap<string, Home>
  /** The part a card of the map asked for: it opens instead of the first. */
  asked: string | null
  search: string
  /** H3 A: only what the episode brought of one kind. */
  only: { what: 'threads' | 'people' | 'plots'; ids: ReadonlySet<string> } | null
  onConnect: (person: Person) => void
  onResolve: (plot: Plot) => Promise<void>
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const { memberships } = view.chronicle
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map())
  const needle = fold(search.trim())
  const here = new Map(people.map((person) => [person.id, person]))
  const threadsFor = (person: Person) =>
    threadsOf(view.map, person.id, view.episode).filter(
      (thread) =>
        threadMoment(thread, view.episode) !== 'later' &&
        here.has(otherEnd(thread, person.id)) &&
        (only?.what !== 'threads' || only.ids.has(thread.id)),
    )
  const receivedFor = (person: Person) =>
    inheritedAt(view, person.id).filter(
      (piece) => only?.what !== 'threads' || only.ids.has(piece.thread.id),
    )
  const rowOf = (person: Person, under: Person | null = null) => {
    const received = receivedFor(person)
    const repeated = received.filter((piece) => piece.faction_id === under?.id)
    return {
      person,
      threads: threadsFor(person),
      received: received.filter((piece) => !repeated.includes(piece)),
      at: homes.get(person.id)?.at ?? null,
      told: under && repeated.length > 0 ? { faction: under, count: repeated.length } : null,
    }
  }
  const wanted = (person: Person) =>
    (!needle || personMatches(person, search)) &&
    (only?.what !== 'people' || only.ids.has(person.id)) &&
    (only?.what !== 'threads' || threadsFor(person).length + receivedFor(person).length > 0) &&
    only?.what !== 'plots'
  const byName = people.slice().sort((a, b) => a.name.localeCompare(b.name))
  const first = partyFaction(people, memberships, view.episode)?.id ?? null
  const grouped = byHome(byName, here, homes, first)
  // A faction whose people have all left still has its own threads to read.
  const listed = new Set(grouped.map((group) => group.faction?.id))
  const alone = byName.filter((p) => p.kind === 'faction' && !listed.has(p.id))
  const loose = grouped.find((group) => group.faction === null)
  const groups = [
    ...grouped.filter((group) => group.faction !== null),
    ...alone.map((faction) => ({ faction, people: [] as Person[] })),
    ...(loose ? [loose] : []),
  ]
    .map(({ faction, people: list }) => {
      const own = faction && wanted(faction) ? rowOf(faction) : null
      const rows = list.filter(wanted).map((person) => rowOf(person, own && faction))
      return {
        id: faction?.id ?? 'none',
        name:
          faction?.name ??
          (grouped.length > 1 ? t('threads.list.noFaction') : t('threads.list.everyone')),
        // Whoever left is listed and no longer counts, as on the map.
        size: rows.filter((row) => row.at?.state !== 'left' && row.at?.state !== 'later').length,
        // The faction reads first in its own group, to open it and its threads.
        rows: own ? [own, ...rows] : rows,
      }
    })
    .filter((group) => group.rows.length > 0)
  const plotRows = plots.filter(
    (plot) =>
      (!needle ||
        [plot.body, ...plot.people.map((id) => view.people.get(id)?.name ?? '')].some((text) =>
          fold(text).includes(needle),
        )) &&
      (!only || (only.what === 'plots' && only.ids.has(plot.id))),
  )
  const notes = view.map.stickies.filter(
    (sticky) =>
      !only &&
      (!sticky.person_id || view.people.has(sticky.person_id)) &&
      (!needle || fold(sticky.body).includes(needle)),
  )
  const any = view.map.threads.some((thread) => threadMoment(thread, view.episode) !== 'later')
  const wantedPart = asked === looseAreaId ? 'none' : null
  const opening = groups.find((group) => group.id === (wantedPart ?? first))?.id ?? groups[0]?.id
  // What is asked for shows open. Folding by hand wins, for as long as the same thing is asked.
  const asking = needle || only ? `${needle}|${only?.what ?? ''}|` : ''
  const isOpen = (id: string) => toggled.get(asking + id) ?? (asking !== '' || id === opening)
  const toggle = (id: string) => setToggled((was) => new Map(was).set(asking + id, !isOpen(id)))
  return (
    <div className="thr-list" aria-label={t('threads.list.label')} role="region">
      {!any && <Text c="dimmed">{t('threads.list.empty')}</Text>}
      {needle && groups.length === 0 && plotRows.length === 0 && notes.length === 0 && (
        <Text c="dimmed">{t('threads.list.none')}</Text>
      )}
      {groups.map((group) => (
        <ListPart
          key={group.id}
          id={group.id}
          title={group.name}
          count={t('threads.zone.people', { count: group.size })}
          colour={view.factionColours.get(group.id)}
          open={isOpen(group.id)}
          onToggle={() => toggle(group.id)}
        >
          <ul className="thr-list-people">
            {group.rows.map((row) => (
              <ListPerson key={row.person.id} {...row} onConnect={onConnect} />
            ))}
          </ul>
        </ListPart>
      ))}
      {plotRows.length > 0 && (
        <ListPart
          id="plots"
          title={t('threads.layer.plots')}
          count={String(plotRows.length)}
          open={isOpen('plots')}
          onToggle={() => toggle('plots')}
        >
          <PlotList
            plots={plotRows}
            party={party}
            active={null}
            onPick={(plot) => view.open({ kind: 'plot', id: plot.id })}
            onResolve={onResolve}
          />
        </ListPart>
      )}
      {notes.length > 0 && (
        <ListPart
          id="notes"
          title={t('threads.layer.notes')}
          count={String(notes.length)}
          open={isOpen('notes')}
          onToggle={() => toggle('notes')}
        >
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
        </ListPart>
      )}
    </div>
  )
}
