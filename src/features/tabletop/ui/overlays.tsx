import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { usePicture } from '@/shared/ui/use-picture'
import { mediaQuery } from '../api'
import { measurePath, routeMarks, type Point } from '../domain/geometry'
import { useRouteText } from './distance'
import type { Card } from '../domain/model'

/**
 * The measuring tape (RYT-058): an amber line over a dark halo, a diamond at every counted square,
 * waypoint knots and a readout plate near the end: the reader's unit large, squares small (or the
 * reverse when squares are the choice).
 */
export function MeasureTape({
  points,
  large = false,
  plateScale = 1,
}: {
  points: readonly Point[]
  large?: boolean
  /** Multiplies the readout plate, so a board that is zoomed out keeps it readable (RYT-132). */
  plateScale?: number
}) {
  const routeText = useRouteText()
  if (points.length < 2) {
    if (points.length === 1)
      return (
        <g className="tt-tape">
          <circle cx={points[0]![0]} cy={points[0]![1]} r={0.16} className="tt-tape-knot" />
        </g>
      )
    return null
  }
  const route = measurePath(points)
  const text = routeText(route)
  const marks = routeMarks(points)
  const d = points.map(([x, y], i) => `${i ? 'L' : 'M'} ${x} ${y}`).join(' ')
  const [ex, ey] = points.at(-1)!
  const scale = large ? 1.5 : 1
  const w = 2.4 * scale
  const h = 1.05 * scale
  // "120 squares" is longer than "150 ft": the type shrinks until the figure sits inside the plate.
  const fit = (shown: string, size: number) => Math.min(size, (w * 0.92) / (shown.length * 0.56))
  return (
    <g className="tt-tape" aria-hidden="true">
      <path d={d} className="tt-tape-halo" />
      <path d={d} className="tt-tape-line" />
      {marks.map(([x, y], i) => (
        <path
          key={i}
          d={`M ${x} ${y - 0.09} L ${x + 0.09} ${y} L ${x} ${y + 0.09} L ${x - 0.09} ${y} Z`}
          className="tt-tape-mark"
        />
      ))}
      {points.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={0.14} className="tt-tape-knot" />
      ))}
      <g transform={`translate(${ex} ${ey}) scale(${plateScale}) translate(0.35 ${-h - 0.2})`}>
        <rect width={w} height={h} rx={0.14} className="tt-tape-plate" />
        <text
          x={w / 2}
          y={h * 0.55}
          textAnchor="middle"
          className="tt-tape-feet"
          fontSize={fit(text.primary, 0.52 * scale)}
        >
          {text.primary}
        </text>
        <text
          x={w / 2}
          y={h * 0.88}
          textAnchor="middle"
          className="tt-tape-squares"
          fontSize={fit(text.secondary, 0.26 * scale)}
        >
          {text.secondary}
        </text>
      </g>
    </g>
  )
}

/** A ping: rings that expand three times (one static ring with reduced motion), for 4 seconds. */
export function PingRipple({ ping }: { ping: { x: number; y: number; at: string } | null }) {
  const [now, setNow] = useState(() => Date.now())
  const at = ping ? Date.parse(ping.at) : 0
  useEffect(() => {
    if (!ping) return
    const first = window.setTimeout(() => setNow(Date.now()), 0)
    const last = window.setTimeout(() => setNow(Date.now()), Math.max(0, at + 4100 - Date.now()))
    return () => {
      window.clearTimeout(first)
      window.clearTimeout(last)
    }
  }, [at, ping])
  if (!ping || now - at > 4000) return null
  return (
    <g className="tt-ping" transform={`translate(${ping.x} ${ping.y})`} aria-hidden="true">
      <circle r={0.5} className="tt-ping-ring" />
      <circle r={0.5} className="tt-ping-ring is-late" />
      <circle r={0.18} className="tt-ping-core" />
    </g>
  )
}

/** The part of the map the table screen shows, drawn on the DM's board. */
export function TableFrame({
  x,
  y,
  cols,
  rows,
  map,
  state = null,
  squarePx = 64,
  shown = null,
}: {
  x: number
  y: number
  cols: number
  rows: number
  /** The map's size: while the frame moves, what the table will not show is dimmed. */
  map: { cols: number; rows: number }
  /** RYT-075: dragged, or waiting for the square it goes to (the alternative to dragging). */
  state?: 'drag' | 'wait' | null
  /** CSS pixels per square at the board's zoom: the handle keeps a size a finger can take. */
  squarePx?: number
  /** The part of the map in sight, in squares: the tab stays whole inside it (RYT-280). */
  shown?: { left: number; top: number; right: number; bottom: number } | null
}) {
  const { t } = useTranslation()
  const left = x - cols / 2
  const top = y - rows / 2
  // The tab keeps one size on screen at any zoom: 44 CSS pixels to the finger, a slim plate to the eye.
  const px = 1 / squarePx
  const w = 74 * px
  const h = 24 * px
  const target = 44 * px
  // A frame as large as the map along both sides has nowhere to go: a label, not a handle.
  const movable = cols < map.cols || rows < map.rows
  // Over the frame's top edge, moved only as far as it takes to be whole in sight and on the map.
  const within = (value: number, size: number, low: number, high: number) =>
    high - low < size ? low : Math.min(high - size, Math.max(low, value))
  const tabX = within(
    left,
    w,
    Math.max(0, shown?.left ?? 0) + 4 * px,
    Math.min(map.cols, shown?.right ?? map.cols) - 4 * px,
  )
  // On the edge in sight, the top one first: a tab in the middle of the map would belong to nothing.
  const sees = (line: number) => !shown || (line >= shown.top && line <= shown.bottom)
  const edge = sees(top) ? top : sees(top + rows) ? top + rows : null
  const tabY = edge === null ? 0 : edge - h / 2
  return (
    <g className={`tt-frame ${state ? `is-${state}` : ''}`} aria-hidden="true">
      {state && (
        <path
          className="tt-frame-outside"
          fillRule="evenodd"
          d={`M -1 -1 H ${map.cols + 1} V ${map.rows + 1} H -1 Z M ${left} ${top} H ${left + cols} V ${top + rows} H ${left} Z`}
        />
      )}
      <rect x={left} y={top} width={cols} height={rows} className="tt-frame-rect" />
      {/* The handle: drag it to move what the table shows, or tap it and then tap a square. */}
      <g
        transform={`translate(${tabX} ${tabY})`}
        className={movable ? 'tt-frame-handle' : undefined}
        data-frame-handle={movable || undefined}
        display={edge === null ? 'none' : undefined}
      >
        <rect width={w} height={h} rx={5 * px} className="tt-frame-tab" />
        {movable &&
          [0, 1].map((col) =>
            [0, 1, 2].map((row) => (
              <circle
                key={`${col}${row}`}
                cx={(9 + col * 5) * px}
                cy={(7 + row * 5) * px}
                r={1.5 * px}
                className="tt-frame-grip"
              />
            )),
          )}
        <text
          x={(movable ? 22 : 12) * px}
          y={16.5 * px}
          fontSize={13 * px}
          className="tt-frame-label"
        >
          {t('module.tabletop')}
        </text>
        {movable && (
          <rect x={0} y={(h - target) / 2} width={w} height={target} fill="transparent" />
        )}
      </g>
    </g>
  )
}

/** A story card on the table: a parchment plate with type set for reading across the table. */
export function StoryPlate({
  card,
  onClose,
  fit = false,
}: {
  card: Pick<Card, 'title' | 'body' | 'image_path'>
  onClose?: () => void
  /** The table screen: shrink the type until the whole card shows (down to a readable floor). */
  fit?: boolean
}) {
  const { state } = useAuth()
  const { t } = useTranslation()
  const image = useQuery(mediaQuery(state.user?.id ?? 'anonymous', card.image_path))
  // A picture that cannot load leaves the card as text only.
  const picture = usePicture(card.image_path ? image.data : null)
  const plate = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = plate.current
    if (!fit || !el) return
    let k = 1
    el.style.setProperty('--tt-story-k', '1')
    while (el.scrollHeight > el.clientHeight + 1 && k > 0.5) {
      k = Math.round((k - 0.05) * 100) / 100
      el.style.setProperty('--tt-story-k', String(k))
    }
    el.classList.toggle('is-clipped', el.scrollHeight > el.clientHeight + 1)
  }, [fit, card.title, card.body, picture.src])
  return (
    <section className="tt-story" aria-label={t('tabletop.story.onTable')}>
      <div
        ref={plate}
        className={`tt-story-plate ${card.image_path && (image.isPending || picture.src) ? 'has-image' : ''}`}
      >
        {picture.src && (
          <img src={picture.src} alt="" className="tt-story-image" onError={picture.onError} />
        )}
        <div className="tt-story-text">
          <h2 className="tt-story-title">{card.title}</h2>
          {card.body.split(/\n{2,}/).map((paragraph, i) => (
            <p key={i}>{paragraph}</p>
          ))}
        </div>
        {onClose && (
          <button type="button" className="tt-story-close" onClick={onClose}>
            {t('tabletop.story.close')}
          </button>
        )}
      </div>
    </section>
  )
}
