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
  const dimmed = view.matches !== null && !view.matches.has(person.id)
  return (
    <div
      className="thr-person"
      data-dead={now?.status === 'dead' || undefined}
      data-dimmed={dimmed || undefined}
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

export function ZoneNodeView({ data, selected }: NodeProps<ZoneNode>) {
  const view = useMapView()
  const { zone } = data
  return (
    <>
      <NodeResizer
        isVisible={selected && !view.phone}
        minWidth={80}
        minHeight={80}
        color={zone.colour}
        onResizeEnd={(_, box) => view.resizeZone(zone, box)}
      />
      <div className="thr-zone" style={{ '--thr-zone': zone.colour } as CSSProperties}>
        <span className="thr-zone-label user-copy">{zone.name}</span>
      </div>
    </>
  )
}

export function PlotNodeView({ data }: NodeProps<PlotNode>) {
  const { t } = useTranslation()
  const view = useMapView()
  const { plot } = data
  const closed = plot.closed_episode !== null && plot.closed_episode <= view.episode
  return (
    <div
      className="thr-plot"
      data-closed={closed || undefined}
      data-fresh={view.fresh.has(plot.id) || undefined}
    >
      <span className="thr-plot-when">
        {plot.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
        {t('chronicles.ep', { number: plot.from_episode })}
      </span>
      <span className="user-copy">{plot.body}</span>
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
  const width = kind.width * 1.5 + 0.5
  if (ended)
    return (
      <BaseEdge
        id={id}
        path={path}
        className="thr-line is-ended"
        style={{ strokeWidth: 1.5, strokeDasharray: '1 6' }}
        interactionWidth={16}
      />
    )
  const marker = `thr-arrow-${id}`
  const words = motiveText(t, thread)
  const compact = zoom < 0.45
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
      {kind.stroke === 'double' && (
        <path
          d={path}
          className="thr-line-under"
          style={{ stroke: kind.colour, strokeWidth: width * 3 }}
        />
      )}
      <BaseEdge
        id={id}
        path={path}
        className={`thr-line${unsure ? ' is-unsure' : ''}${fresh ? ' is-fresh' : ''}${selected ? ' is-selected' : ''}`}
        style={{
          stroke: kind.stroke === 'double' ? 'var(--thr-paper)' : kind.colour,
          strokeWidth: width,
          strokeDasharray: kind.stroke === 'double' ? undefined : dashes(kind.stroke, width),
        }}
        markerEnd={kind.arrow !== 'none' ? `url(#${marker})` : undefined}
        markerStart={kind.arrow === 'both' ? `url(#${marker})` : undefined}
        interactionWidth={22}
      />
      <EdgeLabelRenderer>
        <button
          type="button"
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
    </>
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
