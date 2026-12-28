import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { ActionIcon, Button, Text, Title } from '@mantine/core'
import { ArrowLeft, Link as LinkIcon, Lock, Pencil } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { splitColumns, tiesAround, type Tie } from '../domain/around'
import { statusAt, type Person } from '../domain/chronicle'
import { factionsOf, membersAt } from '../domain/factions'
import type { ThreadKind } from '../domain/threads'
import { Monogram } from './monogram'
import { useMapView } from './thread-context'
import { KindMark } from './thread-look'
import { dashes, motiveText, threadName } from './thread-words'
import { factText } from './words'

/** What a column lists: people tied by a kind of thread, or (kind null) a faction's members. */
type Row = { key: string; other: Person; tie: Tie | null }
type Group = { key: string; kind: ThreadKind | null; ties: Row[] }
type Line = { key: string; d: string; row: Row; kind: ThreadKind | null; tips: string[] }

const tip = (x: number, y: number, towards: 1 | -1) => `M ${x} ${y} l ${-10 * towards} -5 l 0 10 z`

/** The kind's line with its direction, for a narrow screen where no line reaches the centre. */
function TieMark({ row, kind }: { row: Row; kind: ThreadKind | null }) {
  const colour = kind?.colour ?? 'var(--app-muted)'
  const { towards, back } = ends(row, kind)
  return (
    <svg className="thr-tie-mark" width="30" height="12" viewBox="0 0 30 12" aria-hidden="true">
      <line
        x1={back ? 8 : 0}
        x2={towards ? 22 : 30}
        y1="6"
        y2="6"
        stroke={colour}
        strokeWidth={kind ? kind.width + 1 : 1.5}
        strokeDasharray={kind ? dashes(kind.stroke, kind.width + 1) : undefined}
        strokeLinecap="round"
      />
      {towards && <path d={tip(30, 6, 1)} fill={colour} />}
      {back && <path d={tip(0, 6, -1)} fill={colour} />}
    </svg>
  )
}

/** Whether the line points at the other person and whether it points back at the centre. */
function ends(row: Row, kind: ThreadKind | null) {
  if (!row.tie || !kind || kind.arrow === 'none') return { towards: false, back: false }
  return {
    towards: kind.arrow === 'both' || row.tie.out,
    back: kind.arrow === 'both' || !row.tie.out,
  }
}

/**
 * RYT-274, H1 A: "Their threads". The person in the middle and everyone tied to them around, by
 * kind and with the reason written; a tap puts someone else in the middle. The map keeps its own
 * places. On a narrow screen the same reads down the page.
 */
export function AroundPerson({
  person,
  onCentre,
  onAll,
  onConnect,
  entered,
}: {
  person: Person
  onCentre: (personId: string) => void
  onAll: () => void
  onConnect: () => void
  /** Reached from a control of the page, which has gone; a link leaves the keyboard alone. */
  entered: RefObject<boolean>
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const { chronicle, episode, map, people } = view
  const room = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const met = person.first_episode === null || person.first_episode <= episode
  const here = useMemo(
    () =>
      new Map(
        [...people].filter(
          ([, p]) => !p.archived && (p.first_episode === null || p.first_episode <= episode),
        ),
      ),
    [episode, people],
  )
  const groups = useMemo<Group[]>(() => {
    if (!met) return []
    const tied = tiesAround(person.id, map.threads, view.inherited, map.kinds, here, episode).map(
      ({ kind, ties }) => ({
        key: kind.id,
        kind,
        ties: ties.map((tie) => ({ key: tie.key, other: here.get(tie.other)!, tie })),
      }),
    )
    if (person.kind !== 'faction') return tied
    const members = membersAt(chronicle.memberships, person.id, episode)
      .flatMap((m) => here.get(m.person_id) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name))
    return members.length === 0
      ? tied
      : [
          {
            key: 'members',
            kind: null,
            ties: members.map((other) => ({ key: other.id, other, tie: null })),
          },
          ...tied,
        ]
  }, [chronicle.memberships, episode, here, map.kinds, map.threads, met, person, view.inherited])
  const columns = useMemo(() => splitColumns<Row, Group>(groups), [groups])
  const factions = factionsOf(chronicle.memberships, person.id)
    .filter(
      (m) => m.from_episode <= episode && (m.until_episode === null || episode < m.until_episode),
    )
    .flatMap((m) => here.get(m.faction_id) ?? [])
  const now = statusAt(person, episode)

  // Lines from the middle to each mark, measured where the page has put them.
  const [lines, setLines] = useState<Line[]>([])
  useLayoutEffect(() => {
    const root = room.current
    if (!root) return
    const measure = () => {
      const from = root.getBoundingClientRect()
      const centre = root.querySelector('.thr-around-mark')?.getBoundingClientRect()
      if (!centre) return
      const cx = centre.left + centre.width / 2 - from.left
      const cy = centre.top + centre.height / 2 - from.top
      const next: Line[] = []
      for (const [index, column] of columns.entries()) {
        const side = index === 0 ? -1 : 1
        for (const group of column)
          for (const row of group.ties) {
            const mark = root
              .querySelector(`[data-tie="${CSS.escape(row.key)}"] .chr-mono`)
              ?.getBoundingClientRect()
            if (!mark) continue
            const { towards, back } = ends(row, group.kind)
            const y = mark.top + mark.height / 2 - from.top
            const x = (side < 0 ? mark.right : mark.left) - from.left - side * 5
            const reach = centre.width / 2
            // Lines leave the middle fanned out over its side, so their heads never pile up.
            const lift = Math.max(-0.8, Math.min(0.8, (y - cy) / 260)) * reach
            const startX = cx + side * (Math.sqrt(reach * reach - lift * lift) + 6)
            const startY = cy + lift
            const a = startX + (back ? side * 9 : 0)
            const b = x - (towards ? side * 9 : 0)
            const bend = (b - a) / 2
            next.push({
              key: row.key,
              row,
              kind: group.kind,
              d: `M ${a} ${startY} C ${a + bend} ${startY} ${b - bend} ${y} ${b} ${y}`,
              tips: [
                ...(towards ? [tip(x, y, side)] : []),
                ...(back ? [tip(startX, startY, side < 0 ? 1 : -1)] : []),
              ],
            })
          }
      }
      setLines(next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    // A row that grows (its words wrap, a face loads) moves the ones below without moving the room.
    root.querySelectorAll('.thr-around-side').forEach((side) => observer.observe(side))
    return () => observer.disconnect()
  }, [columns])

  // Whoever is put in the middle takes the keyboard: what was pressed to get here has gone.
  const was = useRef<string | null>(null)
  useEffect(() => {
    const first = was.current === null
    if (was.current === person.id) return
    was.current = person.id
    if (first && !entered.current) return
    focusWhenReady(() => heading.current, { preventScroll: true })
    heading.current?.scrollIntoView({ block: 'nearest' })
  }, [entered, person.id])

  const row = ({ key, other, tie }: Row, kind: ThreadKind | null) => {
    const words = tie ? motiveText(t, tie.thread) : other.role
    const by = tie?.via ? people.get(tie.via) : null
    return (
      <li key={key} className="thr-tie" data-tie={key} data-ended={tie?.ended || undefined}>
        <button type="button" className="thr-tie-who" onClick={() => onCentre(other.id)}>
          <TieMark row={{ key, other, tie }} kind={kind} />
          <Monogram person={other} />
          <span className="thr-tie-text user-copy">
            <span className="thr-tie-name">
              {other.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
              {other.name}
            </span>
            {words && <span className="thr-tie-why">{words}</span>}
            {(by || tie?.ended) && (
              <span className="thr-tie-note">
                {by
                  ? t('threads.faction.by', { name: by.name })
                  : t('threads.thread.ended', { number: tie?.thread.until_episode })}
              </span>
            )}
          </span>
        </button>
        {tie && (
          <ActionIcon
            variant="subtle"
            color="gray"
            size={44}
            aria-label={t('threads.list.open', {
              label: threadName(t, tie.thread, view.kinds, people),
            })}
            onClick={() => view.open({ kind: 'thread', id: tie.thread.id })}
          >
            <Pencil size={16} aria-hidden="true" />
          </ActionIcon>
        )}
      </li>
    )
  }

  return (
    <section className="thr-around" aria-labelledby="thr-around-name">
      <Button
        variant="subtle"
        className="thr-around-back"
        leftSection={<ArrowLeft size={16} aria-hidden="true" />}
        onClick={onAll}
      >
        {t('threads.focusAll')}
      </Button>
      <div className="thr-around-room" ref={room} data-empty={groups.length === 0 || undefined}>
        <svg className="thr-around-lines" aria-hidden="true">
          {lines.map(({ key, d, kind, row: { tie }, tips }) => {
            const colour = tie?.ended ? 'var(--app-muted)' : (kind?.colour ?? 'var(--app-muted)')
            const width = kind ? kind.width + 1 : 1.5
            return (
              <g key={key} opacity={tie?.ended ? 0.5 : undefined}>
                <path
                  d={d}
                  fill="none"
                  stroke={colour}
                  strokeWidth={kind?.stroke === 'double' ? width * 2.4 : width}
                  strokeDasharray={
                    tie?.ended
                      ? dashes('dotted', width)
                      : kind
                        ? dashes(kind.stroke, width)
                        : undefined
                  }
                  strokeLinecap="round"
                />
                {kind?.stroke === 'double' && (
                  <path
                    className="thr-gap"
                    d={d}
                    fill="none"
                    stroke="var(--app-bg)"
                    strokeWidth={width * 0.8}
                  />
                )}
                {tips.map((shape) => (
                  <path key={shape} d={shape} fill={colour} />
                ))}
              </g>
            )
          })}
        </svg>
        <header className="thr-around-centre">
          <span className="thr-around-mark">
            <Monogram person={person} large />
          </span>
          <div className="thr-around-words">
            <Title
              order={2}
              id="thr-around-name"
              className="thr-around-name"
              tabIndex={-1}
              ref={heading}
            >
              <button
                type="button"
                className="thr-list-open user-copy"
                onClick={() => view.open({ kind: 'person', id: person.id })}
              >
                {person.dm_only && <Lock size={14} aria-label={t('chronicles.dmOnly')} />}
                {person.name}
              </button>
            </Title>
            {now && now.status !== 'alive' && (
              <span className="chr-meta user-copy">{factText(t, now)}</span>
            )}
            {factions.map((faction) => (
              <button
                key={faction.id}
                type="button"
                className="thr-around-faction user-copy"
                onClick={() => onCentre(faction.id)}
              >
                {faction.name}
              </button>
            ))}
            {met && (
              <Button
                variant="default"
                size="sm"
                leftSection={<LinkIcon size={16} aria-hidden="true" />}
                onClick={onConnect}
              >
                {t('threads.person.connect')}
              </Button>
            )}
          </div>
        </header>
        {groups.length === 0 && (
          <Text c="dimmed" className="thr-around-none">
            {met
              ? t('threads.person.noThreads')
              : t('threads.around.later', { number: person.first_episode })}
          </Text>
        )}
        {columns.map((column, index) =>
          column.length === 0 ? null : (
            <div key={index} className="thr-around-side" data-side={index === 0 ? 'left' : 'right'}>
              {column.map((group) => (
                <Fragment key={group.key}>
                  <h3 className="thr-around-kind user-copy">
                    {group.kind && <KindMark kind={group.kind} />}
                    {group.kind?.name ?? t('threads.around.members')}
                  </h3>
                  <ul className="thr-around-list">{group.ties.map((x) => row(x, group.kind))}</ul>
                </Fragment>
              ))}
            </div>
          ),
        )}
      </div>
    </section>
  )
}
