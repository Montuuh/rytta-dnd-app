import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEventHandler,
} from 'react'
import { VisuallyHidden } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { Zone } from '../domain/threads'
import { ringLine, zoneRing } from '../domain/zone-ring'

type Point = { x: number; y: number }

const gap = 10
/** Before a card is measured: a name on one line and its counts. */
const fallback = 64

/**
 * E1 C: the phone's far view. The zones as cards on a ring that fits the screen, the party's zone
 * in the middle, one line per pair of zones that share threads. It is a sketch of the map, not to
 * scale: a card slides in from where its zone stands and a tap goes back to the zone on the map.
 * Pinching on the empty room still zooms the map underneath.
 */
export function ZoneRing({
  zones,
  party,
  counts,
  bundles,
  origin,
  onPick,
  onKeyDown,
}: {
  zones: Zone[]
  party: string | null
  counts: ReadonlyMap<string, { people: number; plots: number }>
  bundles: { from: string; to: string; count: number }[]
  /** Where a zone's centre is on screen now, in px from the ring's top left. */
  origin: (zone: Zone) => Point | null
  onPick: (zone: Zone) => void
  /** The map's keys (undo and redo) work from the cards too. */
  onKeyDown: KeyboardEventHandler<HTMLDivElement>
}) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0, bottom: 0 })
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(new Map())
  const [entered, setEntered] = useState(false)
  // Where each card starts from, read once when the ring opens.
  const [from] = useState(() => new Map(zones.map((zone) => [zone.id, origin(zone)])))

  // The room, less what the map's own controls take at the bottom.
  useLayoutEffect(() => {
    const node = root.current
    if (!node) return
    const measure = () => {
      const box = node.getBoundingClientRect()
      const dock = node.parentElement?.querySelector('.thr-legend-dock')?.getBoundingClientRect()
      setRoom({
        width: box.width,
        height: box.height,
        bottom: dock ? Math.max(0, box.bottom - dock.top) + gap : gap,
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const card = Math.min(168, Math.max(120, (room.width - 3 * gap) / 2))
  const ring = useMemo(
    () =>
      zoneRing(zones, party, {
        width: room.width,
        height: room.height,
        top: gap,
        bottom: room.bottom,
        card,
        heights,
        fallback,
        gap,
      }),
    [card, heights, party, room, zones],
  )

  // Cards are measured as drawn; the ring is laid out again when a name wraps differently.
  const ids = zones.map((zone) => zone.id).join(' ')
  useLayoutEffect(() => {
    const node = root.current
    if (!node) return
    const read = () => {
      const next = new Map<string, number>()
      for (const el of node.querySelectorAll<HTMLElement>('[data-zone]'))
        next.set(el.dataset.zone!, el.offsetHeight)
      setHeights((was) =>
        next.size === was.size && [...next].every(([id, h]) => was.get(id) === h) ? was : next,
      )
    }
    const observer = new ResizeObserver(read)
    for (const el of node.querySelectorAll('[data-zone]')) observer.observe(el)
    return () => observer.disconnect()
  }, [ids])
  // Once measured, the cards slide from where their zones stand into the ring.
  const measured = heights.size > 0
  useLayoutEffect(() => {
    if (!measured) return
    const frame = requestAnimationFrame(() => setEntered(true))
    return () => cancelAnimationFrame(frame)
  }, [measured])

  const byId = new Map(zones.map((zone) => [zone.id, zone]))
  const centre = (party && ring.spots.get(party)) || null
  // The lines are drawn for the eye; each card also says which zones it shares threads with.
  const shares = (id: string) =>
    bundles
      .filter((pair) => pair.from === id || pair.to === id)
      .map((pair) => ({
        zone: byId.get(pair.from === id ? pair.to : pair.from),
        count: pair.count,
      }))
      .filter((pair) => pair.zone !== undefined)
      .sort((a, b) => b.count - a.count)
      .map((pair) => `${pair.zone!.name} (${pair.count})`)
      .join(', ')
  const ordered = [...zones].sort((a, b) => {
    const p = ring.spots.get(a.id)
    const q = ring.spots.get(b.id)
    return (p?.y ?? 0) - (q?.y ?? 0) || (p?.x ?? 0) - (q?.x ?? 0)
  })

  return (
    <div
      ref={root}
      className="thr-ring"
      onKeyDown={onKeyDown}
      data-entered={entered || undefined}
      data-scrolls={ring.height > room.height + 1 || undefined}
    >
      <div className="thr-ring-room" style={{ height: ring.height }}>
        <svg className="thr-ring-lines" width={room.width} height={ring.height} aria-hidden="true">
          {bundles.map((pair) => {
            const a = ring.spots.get(pair.from)
            const b = ring.spots.get(pair.to)
            if (!a || !b || !byId.has(pair.from) || !byId.has(pair.to)) return null
            const outer = party !== null && pair.from !== party && pair.to !== party
            return (
              <path
                key={`${pair.from}-${pair.to}`}
                className={outer ? 'thr-bundle is-around' : 'thr-bundle'}
                d={ringLine(a, b, outer ? centre : null)}
                style={{ '--thr-bundle': Math.min(8, 1 + pair.count / 2) } as CSSProperties}
              />
            )
          })}
        </svg>
        <ul className="thr-ring-cards" aria-label={t('threads.ring')}>
          {ordered.map((zone) => {
            const at = ring.spots.get(zone.id)
            if (!at) return null
            const start = from.get(zone.id)
            const count = counts.get(zone.id) ?? { people: 0, plots: 0 }
            const style = {
              '--thr-zone': zone.colour,
              left: at.x,
              top: at.y,
              width: card,
              translate:
                !entered && start
                  ? `calc(-50% + ${start.x - at.x}px) calc(-50% + ${start.y - at.y}px)`
                  : undefined,
            } as CSSProperties
            return (
              <li key={zone.id}>
                <button
                  type="button"
                  className="thr-ring-card"
                  data-zone={zone.id}
                  data-party={zone.id === party || undefined}
                  style={style}
                  onClick={() => onPick(zone)}
                >
                  <span className="thr-zone-card-name user-copy">{zone.name}</span>
                  <span className="thr-zone-card-counts">
                    {[
                      t('threads.zone.people', { count: count.people }),
                      count.plots > 0 ? t('threads.zone.plots', { count: count.plots }) : null,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                  {shares(zone.id) && (
                    <VisuallyHidden>{`. ${t('threads.ring.shares', { zones: shares(zone.id) })}`}</VisuallyHidden>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
