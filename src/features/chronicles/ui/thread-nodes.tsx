import { useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  NodeResizer,
  Position,
  useInternalNode,
  useViewport,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { ActionIcon } from '@mantine/core'
import { Flag, FoldVertical, LogIn, LogOut, Lock, UnfoldVertical } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { statusAt, type Person } from '../domain/chronicle'
import type { MemberState } from '../domain/faction-map'
import { milestoneAt, type Plot, type Sticky, type Thread, type Zone } from '../domain/threads'
import { Monogram } from './monogram'
import { monogramSize, useMapView } from './thread-context'
import { KindMark } from './thread-look'
import { dashes, motiveText } from './thread-words'
import { keepShortWords } from './fit-view'
import { factText } from './words'
import { ZoneCounts } from './zone-counts'

/** `away`: a member of a faction standing in its frame who is not in it at the episode. */
export type PersonNode = Node<{ person: Person; away?: MemberState }, 'person'>
/** RYT-239: a faction's banner, or the faction folded into one node with its members' faces. */
export type FactionNode = Node<
  { faction: Person; colour: string; count: number; folded: boolean; faces: Person[] },
  'faction'
>
/** The frame around a faction's members when no zone carries its name. */
export type FrameNode = Node<{ colour: string }, 'frame'>
export type StickyNode = Node<{ sticky: Sticky }, 'sticky'>
export type ZoneNode = Node<{ zone: Zone }, 'zone'>
export type PlotNode = Node<{ plot: Plot }, 'plot'>
export type MapNode = PersonNode | StickyNode | ZoneNode | PlotNode | FactionNode | FrameNode
/** `merged`: a folded faction's threads of one kind with one other end, drawn as this one. */
export type ThreadEdge = Edge<
  { thread: Thread; lane: number; lanes: number; merged?: number; other?: string },
  'thread'
>
export type LinkEdge = Edge<Record<string, never>, 'link'>
export type BundleEdge = Edge<{ count: number; around?: string }, 'bundle'>
export type Box = { x: number; y: number; width: number; height: number }

/**
 * A long press on touch opens the person's radial menu (RYT-215); a move before it cancels it.
 * The finger stays down: the map follows it to the Thread item and on to a person.
 */
function useLongPress(onLong: (at: { x: number; y: number }, pointerId: number) => void) {
  const timer = useRef<number | null>(null)
  const start = useRef<{ x: number; y: number; pointerId: number } | null>(null)
  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }
  return {
    onPointerDown: (event: ReactPointerEvent) => {
      if (event.pointerType !== 'touch') return
      start.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId }
      cancel()
      timer.current = window.setTimeout(() => {
        timer.current = null
        const from = start.current
        if (from) onLong({ x: from.x, y: from.y }, from.pointerId)
      }, 480)
    },
    onPointerMove: (event: ReactPointerEvent) => {
      const from = start.current
      if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > 8) cancel()
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
  }
}

/** A person on the map: their mark, their name and what holds for them after the episode. */
export function PersonNodeView({ data, selected }: NodeProps<PersonNode>) {
  const { t } = useTranslation()
  const view = useMapView()
  const { person } = data
  const now = statusAt(person, view.episode)
  const milestone = view.layers.milestones ? milestoneAt(person, view.episode) : null
  const fresh = view.fresh.get(person.id)
  const size = monogramSize(person.size)
  const press = useLongPress((at, pointerId) => view.radial(person.id, at, pointerId))
  // H1 D: a selection, a focus or a search fades everyone it is not about.
  const dimmed = view.highlight !== null && !view.highlight.people.has(person.id)
  const away = data.away
  return (
    <div
      className="thr-person"
      data-away={away ? true : undefined}
      data-dead={now?.status === 'dead' || undefined}
      data-dimmed={dimmed || undefined}
      data-ringed={view.ringed.has(person.id) || undefined}
      data-fresh={fresh ? true : undefined}
      data-picking={view.picking !== null && view.picking !== person.id ? true : undefined}
      data-selected={selected || undefined}
      style={{ '--thr-mono': `${size}px` } as CSSProperties}
      {...press}
    >
      <div className="thr-person-mark">
        <Monogram person={person} />
        {away && away.state !== 'in' && (
          <span className="thr-away-mark" aria-hidden="true">
            {away.state === 'left' ? <LogOut size={12} /> : <LogIn size={12} />}
          </span>
        )}
        <Handle
          type="target"
          id="t"
          position={Position.Top}
          className="thr-anchor"
          isConnectableStart={false}
        />
        <Handle
          type="source"
          id="a"
          position={Position.Top}
          className="thr-anchor"
          isConnectable={false}
        />
        {!view.phone && (
          <Handle
            type="source"
            id="knob"
            position={Position.Right}
            className="thr-knob"
            isConnectableEnd={false}
            title={t('threads.dropOnPerson')}
          />
        )}
      </div>
      {milestone && (
        <span className="thr-pennant user-copy" title={milestone.body}>
          <Flag size={12} aria-hidden="true" />
          <span className="thr-pennant-text">{milestone.body}</span>
        </span>
      )}
      <span className="thr-person-labels">
        <span className="thr-person-name user-copy">
          {person.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
          {person.name}
        </span>
        {now && now.status !== 'alive' && (
          <span className={`thr-person-status user-copy chr-cert-${now.certainty}`}>
            {factText(t, now)}
          </span>
        )}
        {away && (
          <span className="thr-person-away">
            {away.state === 'left'
              ? t('threads.faction.left', { episode: away.until })
              : away.state === 'later'
                ? t('threads.faction.later', { episode: away.from })
                : null}
          </span>
        )}
        {fresh && <span className="thr-fresh">{t('threads.changedBy', { name: fresh })}</span>}
      </span>
    </div>
  )
}

/**
 * RYT-239: a faction's banner on the top edge of its frame, where its threads end; folded, the
 * faction is one node with its members' faces and every thread of theirs merged onto it.
 */
export function FactionNodeView({ data, selected }: NodeProps<FactionNode>) {
  const { t } = useTranslation()
  const view = useMapView()
  const { faction, colour, count, folded, faces } = data
  const press = useLongPress((at, pointerId) => view.radial(faction.id, at, pointerId))
  const dimmed = view.highlight !== null && !view.highlight.people.has(faction.id)
  const shown = faces.slice(0, 4)
  return (
    <div
      className="thr-faction"
      data-folded={folded || undefined}
      data-dimmed={dimmed || undefined}
      data-fresh={view.fresh.has(faction.id) || undefined}
      data-picking={view.picking !== null && view.picking !== faction.id ? true : undefined}
      data-selected={selected || undefined}
      style={{ '--thr-faction': colour } as CSSProperties}
      {...press}
    >
      {folded && (
        <span className="thr-faction-faces" aria-hidden="true">
          {shown.map((person) => (
            <span key={person.id} className="thr-faction-face">
              <Monogram person={person} />
            </span>
          ))}
          {faces.length > shown.length && (
            <span className="thr-faction-more">+{faces.length - shown.length}</span>
          )}
        </span>
      )}
      <span className="thr-faction-pennant">
        <span className="thr-faction-flag" style={{ color: inkOn(colour) } as CSSProperties}>
          <span className="thr-faction-name user-copy">
            {faction.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
            {faction.name}
          </span>
          <span className="thr-faction-count">{t('threads.faction.members', { count })}</span>
          <Handle
            type="target"
            id="t"
            position={Position.Top}
            className="thr-anchor"
            isConnectableStart={false}
          />
          <Handle
            type="source"
            id="a"
            position={Position.Top}
            className="thr-anchor"
            isConnectable={false}
          />
          {!view.phone && (
            <Handle
              type="source"
              id="knob"
              position={Position.Right}
              className="thr-knob"
              isConnectableEnd={false}
              title={t('threads.dropOnPerson')}
            />
          )}
        </span>
        <ActionIcon
          variant="subtle"
          color="gray"
          size={44}
          className="thr-faction-fold nodrag nopan"
          aria-label={t('threads.faction.fold', { name: faction.name })}
          aria-pressed={folded}
          onClick={(event) => {
            event.stopPropagation()
            view.toggleFold(faction.id)
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {folded ? <UnfoldVertical size={18} /> : <FoldVertical size={18} />}
        </ActionIcon>
      </span>
    </div>
  )
}

/** Dark ink on a light faction colour, light ink on a dark one. */
function inkOn(colour: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255)
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const light = 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!)
  return light > 0.18 ? '#1d140c' : '#fbf6ec'
}

/** The line around a faction's members, in the faction's colour, when no zone carries its name. */
export function FrameNodeView({ data }: NodeProps<FrameNode>) {
  return (
    <div className="thr-faction-frame" style={{ '--thr-faction': data.colour } as CSSProperties} />
  )
}

export function StickyNodeView({ data }: NodeProps<StickyNode>) {
  const { t } = useTranslation()
  const view = useMapView()
  const { sticky } = data
  return (
    <div
      className={`thr-sticky is-${sticky.colour}`}
      data-folded={sticky.folded || undefined}
      data-fresh={view.fresh.has(sticky.id) || undefined}
    >
      {sticky.dm_only && (
        <Lock size={12} aria-label={t('chronicles.dmOnly')} className="thr-lock" />
      )}
      <span className="user-copy">{sticky.body}</span>
      <Handle
        type="target"
        id="t"
        position={Position.Top}
        className="thr-anchor"
        isConnectable={false}
      />
      <Handle
        type="source"
        id="a"
        position={Position.Top}
        className="thr-anchor"
        isConnectable={false}
      />
    </div>
  )
}

/**
 * A zone: a dashed field with its name. Far away (H1 D) it becomes the place's card, with how many
 * people and plots it holds, and a tap zooms into it. The party's zone carries their band.
 */
export function ZoneNodeView({ data, selected }: NodeProps<ZoneNode>) {
  const view = useMapView()
  const { zone } = data
  const counts = view.zoneCounts.get(zone.id) ?? { people: 0, plots: 0 }
  return (
    <>
      <NodeResizer
        isVisible={selected && !view.phone && !view.far}
        minWidth={80}
        minHeight={80}
        color={zone.colour}
        onResizeEnd={(_, box) => view.resizeZone(zone, box)}
      />
      <div
        className="thr-zone"
        data-party={view.partyZone === zone.id || undefined}
        data-dimmed={
          (view.far && view.foundZones !== null && !view.foundZones.has(zone.id)) || undefined
        }
        style={{ '--thr-zone': zone.colour } as CSSProperties}
      >
        {view.far ? (
          <span className="thr-zone-card">
            <span className="thr-zone-card-name user-copy">{keepShortWords(zone.name)}</span>
            <ZoneCounts people={counts.people} plots={counts.plots} />
          </span>
        ) : (
          <span className="thr-zone-label user-copy">{zone.name}</span>
        )}
        <Handle
          type="target"
          id="t"
          position={Position.Top}
          className="thr-anchor"
          isConnectable={false}
        />
        <Handle
          type="source"
          id="a"
          position={Position.Top}
          className="thr-anchor"
          isConnectable={false}
        />
      </div>
    </>
  )
}

export function PlotNodeView({ data }: NodeProps<PlotNode>) {
  const { t } = useTranslation()
  const view = useMapView()
  const { plot } = data
  const closed = plot.closed_episode !== null && plot.closed_episode <= view.episode
  // H2 A: a plot is drawn only while it is open, beside the people it rings.
  return (
    <div
      className="thr-plot-node"
      data-closed={closed || undefined}
      data-fresh={view.fresh.has(plot.id) || undefined}
    >
      <div className="thr-plot">
        <span className="thr-plot-when">
          {plot.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
          {t('chronicles.ep', { number: plot.from_episode })}
        </span>
        <span className="user-copy">{plot.body}</span>
      </div>
      <Handle
        type="target"
        id="t"
        position={Position.Top}
        className="thr-anchor"
        isConnectable={false}
      />
      <Handle
        type="source"
        id="a"
        position={Position.Top}
        className="thr-anchor"
        isConnectable={false}
      />
    </div>
  )
}

/** The centre of a node's mark and its radius, in map units. */
function anchorOf(node: ReturnType<typeof useInternalNode>) {
  if (!node) return null
  const { x, y } = node.internals.positionAbsolute
  const width = node.measured.width ?? 0
  const height = node.measured.height ?? 0
  if (node.type === 'person') {
    const size = monogramSize((node.data as PersonNode['data']).person.size)
    return { x: x + width / 2, y: y + size / 2, r: size / 2 + 4 }
  }
  return { x: x + width / 2, y: y + height / 2, r: Math.min(width, height) / 2 }
}

/** A path between two marks: straight for one thread, bowed apart when two people share several. */
function geometry(
  from: { x: number; y: number; r: number },
  to: { x: number; y: number; r: number },
  bend: number,
) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy) || 1
  const nx = -dy / length
  const ny = dx / length
  const mid = { x: (from.x + to.x) / 2 + nx * bend, y: (from.y + to.y) / 2 + ny * bend }
  const control = { x: (from.x + to.x) / 2 + nx * bend * 2, y: (from.y + to.y) / 2 + ny * bend * 2 }
  const clip = (point: { x: number; y: number; r: number }, toward: { x: number; y: number }) => {
    const ux = toward.x - point.x
    const uy = toward.y - point.y
    const d = Math.hypot(ux, uy) || 1
    return { x: point.x + (ux / d) * point.r, y: point.y + (uy / d) * point.r }
  }
  const start = clip(from, bend ? control : to)
  const end = clip(to, bend ? control : from)
  const path = bend
    ? `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`
    : `M ${start.x} ${start.y} L ${end.x} ${end.y}`
  return { path, mid }
}

/** A thread: the kind's line, its arrows and its words; ended threads stay as a grey trace (H2). */
export function ThreadEdgeView({ id, source, target, data, selected }: EdgeProps<ThreadEdge>) {
  // H1 D: at rest a thread is a quiet line; the threads a selection is about take their kind's
  // colour and words, and the rest fade.
  const { t } = useTranslation()
  const view = useMapView()
  const { zoom } = useViewport()
  const from = anchorOf(useInternalNode(source))
  const to = anchorOf(useInternalNode(target))
  if (!data || !from || !to) return null
  const { thread } = data
  const kind = view.kinds.get(thread.kind_id)
  if (!kind) return null
  const { path, mid } = geometry(from, to, (data.lane - (data.lanes - 1) / 2) * 42)
  const ended = thread.until_episode !== null && view.episode >= thread.until_episode
  const unsure = thread.certainty !== 'confirmed'
  const fresh = view.fresh.get(thread.id)
  const active = selected || Boolean(view.highlight?.threads.has(thread.id)) || Boolean(fresh)
  const mood = active ? '' : view.highlight ? ' is-faded' : ' is-calm'
  const width = active ? kind.width * 1.5 + 0.5 : 1.4
  if (ended)
    return (
      <BaseEdge
        id={id}
        path={path}
        className={`thr-line is-ended${mood}`}
        style={{ strokeWidth: 1.5, strokeDasharray: '1 6' }}
        interactionWidth={24}
      />
    )
  const marker = `thr-arrow-${id}`
  const merged = data.merged && data.merged > 1 ? data.merged : 0
  // The count stands near the folded faction, inside its emptied frame, not among other people.
  const home = data.other === source ? to : from
  const away = data.other === source ? from : to
  const length = Math.hypot(away.x - home.x, away.y - home.y) || 1
  // Just clear of the folded node, never past the middle of the line.
  const reach = Math.min(length * 0.45, home.r * 2 + 40) / length
  const count = {
    x: home.x + (away.x - home.x) * reach,
    y: home.y + (away.y - home.y) * reach,
  }
  // A merged line speaks for several threads: no one motive stands for them all.
  const words = merged ? '' : motiveText(t, thread)
  const compact = zoom < 0.3
  return (
    <>
      <defs>
        <marker
          id={marker}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto-start-reverse"
        >
          <path d="M0 0 L10 5 L0 10 z" fill={kind.colour} />
        </marker>
      </defs>
      {active && kind.stroke === 'double' && (
        <path
          d={path}
          className="thr-line-under"
          style={{ stroke: kind.colour, strokeWidth: width * 3 }}
        />
      )}
      <BaseEdge
        id={id}
        path={path}
        className={`thr-line${unsure ? ' is-unsure' : ''}${fresh ? ' is-fresh' : ''}${selected ? ' is-selected' : ''}${mood}`}
        style={
          {
            '--thr-kind': kind.colour,
            stroke: active && kind.stroke === 'double' ? 'var(--thr-paper)' : undefined,
            strokeWidth: width,
            strokeDasharray: kind.stroke === 'double' ? undefined : dashes(kind.stroke, width),
          } as CSSProperties
        }
        markerEnd={active && kind.arrow !== 'none' ? `url(#${marker})` : undefined}
        markerStart={active && kind.arrow === 'both' ? `url(#${marker})` : undefined}
        interactionWidth={36}
      />
      {merged > 0 && !active && (
        <EdgeLabelRenderer>
          <span
            className="thr-merged"
            aria-hidden="true"
            style={
              {
                transform: `translate(-50%, -50%) translate(${count.x}px, ${count.y}px)`,
                '--thr-kind': kind.colour,
              } as CSSProperties
            }
          >
            ×{merged}
          </span>
        </EdgeLabelRenderer>
      )}
      {active && (
        <EdgeLabelRenderer>
          <button
            type="button"
            tabIndex={-1}
            className="thr-label nodrag nopan"
            data-merged={merged > 0 || undefined}
            data-unsure={unsure || undefined}
            data-compact={compact || undefined}
            data-fresh={fresh ? true : undefined}
            aria-label={
              merged && data.other
                ? t('threads.faction.mergedOpen', {
                    count: merged,
                    kind: kind.name,
                    name: view.people.get(data.other)?.name ?? '',
                  })
                : t('threads.list.open', {
                    label: [kind.name, words].filter(Boolean).join(': '),
                  })
            }
            style={
              {
                transform: `translate(-50%, -50%) translate(${(merged ? count : mid).x}px, ${(merged ? count : mid).y}px)${compact ? '' : ' scale(var(--thr-lift, 1))'}`,
                '--thr-kind': kind.colour,
              } as CSSProperties
            }
            onClick={() =>
              view.open(
                data.other ? { kind: 'person', id: data.other } : { kind: 'thread', id: thread.id },
              )
            }
          >
            {unsure && (
              <span className="thr-doubt" aria-hidden="true">
                ?
              </span>
            )}
            <KindMark kind={kind} size={14} />
            {merged > 0 && <span className="thr-label-text">×{merged}</span>}
            {!compact && words && <span className="thr-label-text user-copy">{words}</span>}
            {!compact && fresh && <span className="thr-label-by">{fresh}</span>}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

/**
 * H1 D, far away: the threads between two zones as one line, thicker the more there are. A line
 * between two zones around the centre zone (`around`) bows away from it, lighter, so the lines
 * that cross the middle are the ones that end there.
 */
export function BundleEdgeView({ id, source, target, data }: EdgeProps<BundleEdge>) {
  const from = anchorOf(useInternalNode(source))
  const to = anchorOf(useInternalNode(target))
  const centre = anchorOf(useInternalNode(data?.around ?? source))
  if (!from || !to || !data) return null
  const style = { '--thr-bundle': Math.min(8, 1 + data.count / 2) } as CSSProperties
  if (!data.around || !centre)
    return (
      <BaseEdge
        id={id}
        path={geometry({ ...from, r: 0 }, { ...to, r: 0 }, 0).path}
        className="thr-bundle"
        style={style}
        interactionWidth={0}
      />
    )
  // The curve's middle sits at least as far from the centre as its ends, on the side away from it.
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
  let dx = mid.x - centre.x
  let dy = mid.y - centre.y
  let away = Math.hypot(dx, dy)
  if (away < 1) {
    // Facing zones: bow to one side of the chord.
    dx = from.y - to.y
    dy = to.x - from.x
    away = 0
  }
  const unit = Math.hypot(dx, dy) || 1
  const ring =
    (Math.hypot(from.x - centre.x, from.y - centre.y) +
      Math.hypot(to.x - centre.x, to.y - centre.y)) /
    2
  const reach = Math.max(away, ring * 0.9)
  const control = {
    x: 2 * (centre.x + (dx / unit) * reach) - mid.x,
    y: 2 * (centre.y + (dy / unit) * reach) - mid.y,
  }
  return (
    <BaseEdge
      id={id}
      path={`M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`}
      className="thr-bundle is-around"
      style={style}
      interactionWidth={0}
    />
  )
}

/** The dotted line from a note or a plot thread to who it is about. */
export function LinkEdgeView({ id, source, target }: EdgeProps<LinkEdge>) {
  const from = anchorOf(useInternalNode(source))
  const to = anchorOf(useInternalNode(target))
  if (!from || !to) return null
  const { path } = geometry(from, to, 0)
  return <BaseEdge id={id} path={path} className="thr-link" interactionWidth={0} />
}
