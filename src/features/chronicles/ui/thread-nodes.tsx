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
import { Flag, Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { statusAt, type Person } from '../domain/chronicle'
import { milestoneAt, type Plot, type Sticky, type Thread, type Zone } from '../domain/threads'
import { Monogram } from './monogram'
import { monogramSize, useMapView } from './thread-context'
import { KindMark } from './thread-look'
import { dashes, motiveText } from './thread-words'
import { factText } from './words'

export type PersonNode = Node<{ person: Person }, 'person'>
export type StickyNode = Node<{ sticky: Sticky }, 'sticky'>
export type ZoneNode = Node<{ zone: Zone }, 'zone'>
export type PlotNode = Node<{ plot: Plot }, 'plot'>
export type MapNode = PersonNode | StickyNode | ZoneNode | PlotNode
export type ThreadEdge = Edge<{ thread: Thread; lane: number; lanes: number }, 'thread'>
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
  return (
    <div
      className="thr-person"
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
        {fresh && <span className="thr-fresh">{t('threads.changedBy', { name: fresh })}</span>}
      </span>
    </div>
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
  const { t } = useTranslation()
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
        style={{ '--thr-zone': zone.colour } as CSSProperties}
      >
        {view.far ? (
          <span className="thr-zone-card">
            <span className="thr-zone-card-name user-copy">{zone.name}</span>
            <span className="thr-zone-card-counts">
              {[
                t('threads.zone.people', { count: counts.people }),
                counts.plots > 0 ? t('threads.zone.plots', { count: counts.plots }) : null,
              ]
                .filter(Boolean)
                .join(', ')}
            </span>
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
  const words = motiveText(t, thread)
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
      {active && (
        <EdgeLabelRenderer>
          <button
            type="button"
            tabIndex={-1}
            className="thr-label nodrag nopan"
            data-unsure={unsure || undefined}
            data-compact={compact || undefined}
            data-fresh={fresh ? true : undefined}
            aria-label={t('threads.list.open', {
              label: [kind.name, words].filter(Boolean).join(': '),
            })}
            style={
              {
                transform: `translate(-50%, -50%) translate(${mid.x}px, ${mid.y}px)${compact ? '' : ' scale(var(--thr-lift, 1))'}`,
                '--thr-kind': kind.colour,
              } as CSSProperties
            }
            onClick={() => view.open({ kind: 'thread', id: thread.id })}
          >
            {unsure && (
              <span className="thr-doubt" aria-hidden="true">
                ?
              </span>
            )}
            <KindMark kind={kind} size={14} />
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
