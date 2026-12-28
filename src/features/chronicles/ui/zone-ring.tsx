import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEventHandler,
} from 'react'
import { useTranslation } from 'react-i18next'
import type { Zone } from '../domain/threads'
import { ringLine, zoneRing } from '../domain/zone-ring'
import { noticesRoot, watchNotices } from './feedback'
import { ZoneCounts } from './zone-counts'

type Point = { x: number; y: number }

const gap = 10
/** Before a card is measured: a name on one line and its counts. */
const fallback = 64

/** The wheel's zoom step per line, page or pixel scrolled, and on a Mac trackpad's pinch. */
const wheelStep = { line: 0.05, page: 1, pixel: 0.002, mac: 10 }

/**
 * E1 C: the phone's far view. The zones as cards on a ring that fits the screen, the party's zone
 * in the middle, one line per pair of zones that share threads. It is a sketch of the map, not to
 * scale: a card slides in from where its zone stands and a tap goes back to the zone on the map.
 * Pinching on the empty room still zooms the map underneath; on a ring that scrolls, the ring
 * passes the pinch on.
 */
export function ZoneRing({
  zones,
  party,
  counts,
  found,
  bundles,
  origin,
  onPick,
  onKeyDown,
  onZoom,
}: {
  zones: Zone[]
  party: string | null
  counts: ReadonlyMap<string, { people: number; plots: number }>
  /** The zones that hold whom the search finds; null when there is no search. */
  found: ReadonlySet<string> | null
  bundles: { from: string; to: string; count: number }[]
  /** Where a zone's centre is on screen now, in px from the ring's top left. */
  origin: (zone: Zone) => Point | null
  onPick: (zone: Zone) => void
  /** The map's keys (undo and redo) work from the cards too. */
  onKeyDown: KeyboardEventHandler<HTMLDivElement>
  /** A pinch (or Ctrl and the wheel) on a ring that scrolls zooms the map: by `factor`, about `at`. */
  onZoom: (factor: number, at: Point) => void
}) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0, dock: gap, reserve: gap })
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(new Map())
  const [entered, setEntered] = useState(false)
  // The search's own box hangs over the top of the map: the ring starts below it.
  const searching = found !== null
  const [covered, setCovered] = useState(0)
  useLayoutEffect(() => {
    const measure = () => {
      const frame = root.current?.parentElement?.getBoundingClientRect()
      const box = searching
        ? document.querySelector('.thr-phone-search')?.getBoundingClientRect()
        : undefined
      setCovered(frame && box ? Math.max(0, Math.round(box.bottom - frame.top)) : 0)
    }
    measure()
    if (!searching) return
    // The box opens and closes while its words stay: the focus moves each time, and it has
    // settled a moment later.
    let later = 0
    const settle = () => {
      window.clearTimeout(later)
      later = window.setTimeout(measure, 250)
    }
    document.addEventListener('focusin', settle)
    document.addEventListener('focusout', settle)
    return () => {
      window.clearTimeout(later)
      document.removeEventListener('focusin', settle)
      document.removeEventListener('focusout', settle)
    }
  }, [searching])
  // Where each card starts from, read once when the ring opens.
  const [from] = useState(() => new Map(zones.map((zone) => [zone.id, origin(zone)])))

  // The map's frame, and what its own controls (and a notice over them) take at its foot.
  useLayoutEffect(() => {
    const node = root.current
    const frame = node?.parentElement
    if (!node || !frame) return
    const dock = frame.querySelector<HTMLElement>('.thr-legend-dock')
    const notices = document.querySelector<HTMLElement>(
      `${noticesRoot}[data-position="bottom-center"]`,
    )
    const measure = () => {
      const box = frame.getBoundingClientRect()
      const below = (top: number) => Math.max(0, box.bottom - top) + gap
      const controls = dock ? dock.getBoundingClientRect().top : box.bottom
      const notice = notices?.getBoundingClientRect()
      const shown =
        notice && notice.height > 0 && notice.left < box.right && notice.right > box.left
          ? notice.top
          : box.bottom
      setRoom({
        width: box.width,
        height: box.height,
        dock: below(controls),
        reserve: below(Math.min(controls, shown)),
      })
    }
    measure()
    // A frame later, so laying the ring out again never resizes what is watched in the same frame.
    let later = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(later)
      later = requestAnimationFrame(measure)
    })
    observer.observe(frame)
    if (dock) observer.observe(dock)
    const unwatch = watchNotices(measure)
    return () => {
      cancelAnimationFrame(later)
      observer.disconnect()
      unwatch()
    }
  }, [])

  // A ring that fits stands over the whole frame, clear of the controls and, while one shows, of
  // the notice above them (a notice never makes it scroll). One that does not fit scrolls in the
  // room above the controls, so no card can rest under them.
  const card = Math.min(168, Math.max(120, (room.width - 3 * gap) / 2))
  const inset = room.dock - gap
  const ring = useMemo(() => {
    const base = { width: room.width, top: covered + gap, card, heights, fallback, gap }
    const fits = (bottom: number) => {
      const laid = zoneRing(zones, party, { ...base, height: room.height, bottom })
      return laid.height <= room.height + 1 ? laid : null
    }
    const whole = fits(room.reserve) ?? fits(room.dock)
    if (whole) return { ...whole, scrolls: false }
    return {
      ...zoneRing(zones, party, { ...base, height: room.height - inset, bottom: gap }),
      scrolls: true,
    }
  }, [card, covered, heights, inset, party, room, zones])
  const scrolls = ring.scrolls
  const shown = scrolls ? room.height - inset : room.height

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
    let later = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(later)
      later = requestAnimationFrame(read)
    })
    for (const el of node.querySelectorAll('[data-zone]')) observer.observe(el)
    return () => {
      cancelAnimationFrame(later)
      observer.disconnect()
    }
  }, [ids])
  // Once measured, the cards slide from where their zones stand into the ring.
  const measured = heights.size > 0
  useLayoutEffect(() => {
    if (!measured) return
    const frame = requestAnimationFrame(() => setEntered(true))
    return () => cancelAnimationFrame(frame)
  }, [measured])

  // A ring taller than the screen opens with the party's card in the middle of it.
  const partyAt = party ? ring.spots.get(party) : undefined
  const centred = useRef(false)
  useLayoutEffect(() => {
    const node = root.current
    if (!node || !scrolls || !partyAt || !measured || centred.current) return
    centred.current = true
    node.scrollTop = Math.max(0, partyAt.y - shown / 2)
  }, [measured, partyAt, shown, scrolls])

  // While searching, a ring that scrolls brings the first card found below the search's box.
  const firstFound = found
    ? zones
        .filter((zone) => found.has(zone.id) && ring.spots.has(zone.id))
        .map((zone) => ring.spots.get(zone.id)!.y - (heights.get(zone.id) ?? fallback) / 2)
        .sort((a, b) => a - b)[0]
    : undefined
  useLayoutEffect(() => {
    if (!scrolls || firstFound === undefined) return
    root.current?.scrollTo({ top: Math.max(0, firstFound - covered - gap) })
  }, [covered, firstFound, scrolls])

  // A ring that scrolls takes the touches over the map: a two-finger pinch still zooms it.
  const zoom = useRef(onZoom)
  useLayoutEffect(() => {
    zoom.current = onZoom
  })
  useLayoutEffect(() => {
    const node = root.current
    if (!node || !scrolls) return
    let span = 0
    const pair = (touches: TouchList) => {
      const [a, b] = [touches[0], touches[1]]
      return touches.length === 2 && a && b ? ([a, b] as const) : null
    }
    const apart = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
    const onTouchStart = (event: TouchEvent) => {
      const fingers = pair(event.touches)
      if (fingers) span = apart(...fingers)
    }
    const onTouchMove = (event: TouchEvent) => {
      const fingers = pair(event.touches)
      if (!fingers || span === 0) return
      // Once the page has taken a scroll the touch cannot be held back: the pinch waits.
      if (!event.cancelable) return
      event.preventDefault()
      const [a, b] = fingers
      const now = apart(a, b)
      zoom.current(now / span, { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 })
      span = now
    }
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) span = 0
    }
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      // React Flow's wheel step (d3-zoom's default wheelDelta, ten times on a Mac trackpad's
      // pinch), so the ring and the map beneath zoom alike.
      const unit =
        event.deltaMode === 1 ? wheelStep.line : event.deltaMode ? wheelStep.page : wheelStep.pixel
      const pinch = /Mac/.test(navigator.userAgent) ? wheelStep.mac : 1
      zoom.current(2 ** (-event.deltaY * unit * pinch), { x: event.clientX, y: event.clientY })
    }
    node.addEventListener('touchstart', onTouchStart, { passive: true })
    node.addEventListener('touchmove', onTouchMove, { passive: false })
    node.addEventListener('touchend', onTouchEnd, { passive: true })
    node.addEventListener('touchcancel', onTouchEnd, { passive: true })
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      node.removeEventListener('touchstart', onTouchStart)
      node.removeEventListener('touchmove', onTouchMove)
      node.removeEventListener('touchend', onTouchEnd)
      node.removeEventListener('touchcancel', onTouchEnd)
      node.removeEventListener('wheel', onWheel)
    }
  }, [scrolls])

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
      data-scrolls={scrolls || undefined}
      style={scrolls ? { bottom: inset } : undefined}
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
                  data-dimmed={(found !== null && !found.has(zone.id)) || undefined}
                  style={style}
                  aria-label={[
                    zone.name,
                    [
                      t('threads.zone.people', { count: count.people }),
                      count.plots > 0 ? t('threads.zone.plots', { count: count.plots }) : null,
                    ]
                      .filter(Boolean)
                      .join(', '),
                    zone.id === party ? t('threads.ring.party') : null,
                    shares(zone.id) ? t('threads.ring.shares', { zones: shares(zone.id) }) : null,
                  ]
                    .filter(Boolean)
                    .join('. ')}
                  onClick={() => onPick(zone)}
                >
                  <span className="thr-zone-card-name user-copy">{zone.name}</span>
                  <ZoneCounts people={count.people} plots={count.plots} />
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
