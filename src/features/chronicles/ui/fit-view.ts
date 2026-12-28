import type { Node, Rect, Viewport } from '@xyflow/react'
import { noticesRoot } from './feedback'

export type Box = { left: number; top: number; right: number; bottom: number }

/** R28-N4: a one-letter word ("y", "a", "o") goes to the next line with the word after it, never
 * alone at a line's end, as a zone's name wraps on its card. */
export const keepShortWords = (name: string) => name.replace(/(^|\s)([aeouyAEOUY])\s+/g, '$1$2 ')
type Pads = { top: number; right: number; bottom: number; left: number }
type Zoned = { zone?: { name: string; width: number; height: number } }

/** Room kept around a card or a person from the controls and the pane's edges, in px. */
const air = 6
const meets = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const shared = (a: Box, b: Box) =>
  meets(a, b)
    ? (Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
      (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
    : 0

/**
 * R27-S2: far away each zone is a card of a steady size on screen, so zones laid close together
 * (an orbit after Rearrange) may bring two cards over each other. Each overlapping pair steps
 * apart, half each, along the way they overlap least, until every card stands `gap` px from the
 * others (or the tries run out). Answers each card's shift in screen px, in order.
 */
export function apart(cards: Box[], gap = 8) {
  const shift = cards.map(() => ({ x: 0, y: 0 }))
  const at = (i: number): Box => {
    const box = cards[i]!
    const { x, y } = shift[i]!
    return { left: box.left + x, top: box.top + y, right: box.right + x, bottom: box.bottom + y }
  }
  for (let round = 0; round < 40; round++) {
    let moved = false
    for (let i = 0; i < cards.length; i++)
      for (let j = i + 1; j < cards.length; j++) {
        const a = at(i)
        const b = at(j)
        const across = Math.min(a.right, b.right) - Math.max(a.left, b.left) + gap
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) + gap
        if (across <= 0 || down <= 0) continue
        moved = true
        if (across < down) {
          const way = a.left + a.right <= b.left + b.right ? 1 : -1
          shift[i]!.x -= (way * across) / 2
          shift[j]!.x += (way * across) / 2
        } else {
          const way = a.top + a.bottom <= b.top + b.bottom ? 1 : -1
          shift[i]!.y -= (way * down) / 2
          shift[j]!.y += (way * down) / 2
        }
      }
    if (!moved) break
  }
  return shift
}

/** Whether one score comes before another, compared term by term. */
const before = (a: number[], b: number[]) => {
  const at = a.findIndex((v, i) => v !== b[i])
  return at >= 0 && a[at]! < b[at]!
}

/**
 * Resolves once the faces the estimates below measure with are loaded, or after a second. Measured
 * before, they read in a fallback face of other widths, and the fit picks another zoom than the
 * cards it then draws ask for (R38-M2).
 */
export function facesReady() {
  if (!('fonts' in document)) return Promise.resolve()
  const body = getComputedStyle(document.body).fontFamily
  const faces = [`700 16px 'Literata Variable'`, `400 16px ${body}`, `700 16px ${body}`]
  return Promise.race([
    Promise.all(faces.map((face) => document.fonts.load(face))).then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>((done) => setTimeout(done, 1000)),
  ])
}

/** Lines a text takes at `room` px, broken greedily between its `pieces`. */
function wrap(ink: CanvasRenderingContext2D, pieces: string[], room: number) {
  const lines: number[] = []
  for (const piece of pieces) {
    const width = ink.measureText(piece).width
    const last = lines.length - 1
    // A pixel spare: the page lays text out on its own pixel grid.
    if (last >= 0 && lines[last]! + width <= room - 1) lines[last] = lines[last]! + width
    else lines.push(width)
  }
  return { lines: Math.max(1, lines.length), widest: Math.max(0, ...lines) }
}

/**
 * RYT-272: the shortest way to move a view that already reads well so that nobody it shows lies under a
 * tool: beside or over one of them, or both at once. In this order: the fewest stay covered; whoever was
 * whole in the pane stays whole; whoever was covered ends in sight or out of it, not as a sliver at its
 * edge; the shortest way. It moves `reach` at most each way, so what the view was set on stays in it.
 * In screen px.
 */
export function clearOf(
  everyone: Box[],
  tools: Box[],
  room: { width: number; height: number },
  reach = 160,
) {
  const grown = (b: Box, by: number, x = 0, y = 0): Box => ({
    left: b.left - by + x,
    top: b.top - by + y,
    right: b.right + by + x,
    bottom: b.bottom + by + y,
  })
  const pane = { left: 0, top: 0, right: room.width, bottom: room.height }
  const people = everyone.filter((b) => meets(b, grown(pane, reach)))
  const whole = (b: Box) =>
    b.left >= 0 && b.top >= 0 && b.right <= room.width && b.bottom <= room.height
  const under = (b: Box) => tools.some((tool) => meets(grown(b, air), tool))
  const kept = people.filter(whole)
  const covered = people.filter(under)
  if (covered.length === 0) return { x: 0, y: 0 }
  const xs = [0]
  const ys = [0]
  for (const tool of tools)
    for (const b of people) {
      xs.push(tool.right + air - b.left, tool.left - air - b.right)
      ys.push(tool.bottom + air - b.top, tool.top - air - b.bottom)
    }
  for (const b of covered) {
    xs.push(room.width + 1 - b.left, -1 - b.right)
    ys.push(room.height + 1 - b.top, -1 - b.bottom)
  }
  const near = (steps: number[]) => [...new Set(steps)].filter((step) => Math.abs(step) <= reach)
  let best = { x: 0, y: 0, score: [Infinity] }
  for (const x of near(xs))
    for (const y of near(ys)) {
      const at = (b: Box) => grown(b, 0, x, y)
      const score = [
        people.filter((b) => under(at(b))).length,
        kept.filter((b) => !whole(at(b))).length,
        covered.filter((b) => !whole(at(b)) && meets(at(b), pane)).length,
        Math.abs(x) + Math.abs(y),
      ]
      if (before(score, best.score)) best = { x, y, score }
    }
  return { x: best.x, y: best.y }
}

/** A zone's name up close, as threads.css .thr-zone-label draws it: 15 px bold, 12 px aside. */
function labelWidth(name: string) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  const ink = document.createElement('canvas').getContext('2d')
  if (!ink) return name.length * 0.6 * rem + 30
  ink.font = `700 ${0.9375 * rem}px ${getComputedStyle(document.body).fontFamily}`
  return ink.measureText(name).width + 30
}

/** Far away a zone is a card at its middle: its size estimated from its words, as it is drawn
 * (threads.css .thr-zone-card: 13/16/10 px padding, the name in Literata at 17 px, the counts
 * at 13 px below, never narrower than 160 px, 9 or 10rem (threads.css), nor wider than nine tenths of the zone). */
function cardSize(node: Node, zoom: number, counts: string[], column: boolean) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  const zone = (node.data as Zoned).zone
  const least = matchMedia('(min-width: 70em)').matches
    ? 10 * rem
    : column
      ? 160
      : Math.max(160, 9 * rem)
  const room = Math.max(least, 0.9 * (zone?.width ?? 600) * zoom) - 34
  const ink = document.createElement('canvas').getContext('2d')
  if (!ink) return { width: room + 34, height: 25 + 2.6 * rem + 2.5 * rem }
  ink.font = `700 ${1.0625 * rem}px 'Literata Variable', Georgia, serif`
  const name = wrap(ink, keepShortWords(zone?.name ?? '').split(/(?<= )/), room)
  ink.font = `400 ${0.8125 * rem}px ${getComputedStyle(document.body).fontFamily}`
  const told = wrap(
    ink,
    counts.map((part, i) => (i > 0 ? `, ${part}` : part)),
    room,
  )
  return {
    // Words that wrap leave the card at its widest, as a max-content box held by its max-width.
    width: (name.lines > 1 || told.lines > 1 ? room : Math.max(name.widest, told.widest)) + 34,
    height: 27 + name.lines * 1.328 * rem + told.lines * 1.26 * rem,
  }
}

/**
 * R25-S2: the fitted view that reads best. Each candidate is a part of the map's pane (beside an
 * open column and panel, or over them; with wide or narrow edges), a zoom from the nearest that
 * holds the whole map down to the least, and the map set to either side of the room it leaves.
 * What the map shows there (the zone cards far away, the people near) is scored, in order: inside
 * the pane; the fewest things hidden under the toolbar, the focus banner, the zoom buttons, the kinds, the off-map
 * and plots buttons, the minimap or each other; clear of the column and the panel, else the
 * fewest under them; no further out than `least` unless that clears more; by the
 * area still covered;
 * then the nearest zoom, the wider edges, the column kept, and the map centred.
 */
export function bestFit({
  board,
  room,
  wide,
  bounds,
  least,
  cards,
  nodes,
  floor,
  farAt,
  regions,
  counts,
}: {
  board: HTMLElement | null
  room: DOMRect
  wide: boolean
  bounds: Rect
  least: number
  cards: boolean
  nodes: Node[]
  /** The furthest the map zooms out at all. */
  floor: number
  /** Whether the map shows its zones as cards at a zoom (far, from where it is now). */
  farAt: (zoom: number) => boolean
  /** Parts of the pane to try, best first: their pads, and whether they keep the sides clear. */
  regions: { pads: Pads; rank: number }[]
  /** What a zone's card counts, as it reads under its name. */
  counts: (zone: string) => string[]
}): Viewport {
  const at = (selector: string) =>
    [...(board?.querySelectorAll(selector) ?? [])]
      .map((node) => node.getBoundingClientRect())
      .filter((box) => box.width > 0)
      .map((box) => ({
        left: box.left - room.left,
        top: box.top - room.top,
        right: box.right - room.left,
        bottom: box.bottom - room.top,
      }))
  // What the reader opened and closes: the column, a panel, and the notice with its Undo, which
  // stays a few seconds over the map's foot.
  const sides = [
    ...at('.thr-plots-col, .thr-frame > .thr-panel'),
    ...[...document.querySelectorAll(`${noticesRoot} .mantine-Notification-root`)]
      .map((node) => node.getBoundingClientRect())
      .filter((box) => box.width > 0)
      .map((box) => ({
        left: box.left - room.left,
        top: box.top - room.top,
        right: box.right - room.left,
        bottom: box.bottom - room.top,
      })),
  ]
  const column = !!board?.querySelector('.thr-frame[data-plots]')
  const controls = [
    ...(wide ? at(':scope > .thr-toolbar') : []),
    ...at('.thr-zoom, .thr-dock-stack > *, .thr-banner'),
  ]
  // Far away the minimap steps out of sight.
  const minimap = at('.thr-minimap')
  const zones = nodes.filter((n) => n.type === 'zone')
  const people = nodes.filter((n) => n.type === 'person')
  const sizes = new Map<string, { width: number; height: number }>()
  // Far away the cards' shapes depend on the zoom alone: worked out once per zoom, then moved.
  const drawnAt = new Map<number, Box[]>()
  const shows = (view: Viewport): Box[] => {
    const far = cards && farAt(view.zoom)
    const known = far && drawnAt.get(view.zoom)
    if (known)
      return known.map((b) => ({
        left: b.left + view.x,
        top: b.top + view.y,
        right: b.right + view.x,
        bottom: b.bottom + view.y,
      }))
    if (far && (view.x !== 0 || view.y !== 0)) {
      shows({ x: 0, y: 0, zoom: view.zoom })
      return shows(view)
    }
    if (far) {
      const cards = zones.map((n) => {
        const key = `${n.id}:${view.zoom.toFixed(3)}`
        const size = sizes.get(key) ?? cardSize(n, view.zoom, counts(n.id), column)
        sizes.set(key, size)
        const zone = (n.data as Zoned).zone
        const x = (n.position.x + (zone?.width ?? 0) / 2) * view.zoom + view.x
        // In the middle of its zone, or hung from its top when taller (threads.css).
        const tall = (zone?.height ?? 0) * view.zoom
        const top = n.position.y * view.zoom + view.y + Math.max(0, (tall - size.height) / 2)
        return {
          left: x - size.width / 2,
          top,
          right: x + size.width / 2,
          bottom: top + size.height,
        }
      })
      // Stepped apart as the map draws them (threads-place.tsx, the far cards' shift).
      const shift = apart(cards)
      const drawn = cards.map((b, i) => ({
        left: b.left + shift[i]!.x,
        top: b.top + shift[i]!.y,
        right: b.right + shift[i]!.x,
        bottom: b.bottom + shift[i]!.y,
      }))
      drawnAt.set(view.zoom, drawn)
      return drawn
    }
    // Near, the people and each zone's name at its top left, which keeps its size on screen.
    const names = zones.map((n) => {
      const zone = (n.data as Zoned).zone
      const left = n.position.x * view.zoom + view.x + 18 * Math.min(1, view.zoom)
      const middle = n.position.y * view.zoom + view.y
      const width = Math.min(labelWidth(zone?.name ?? ''), ((zone?.width ?? 0) + 360) * view.zoom)
      return { left, top: middle - 17, right: left + width, bottom: middle + 17 }
    })
    return [
      ...names,
      ...people.map((n) => {
        const left = n.position.x * view.zoom + view.x
        const top = n.position.y * view.zoom + view.y
        return {
          left,
          top,
          right: left + (n.measured?.width ?? 132) * view.zoom,
          bottom: top + (n.measured?.height ?? 110) * view.zoom,
        }
      }),
    ]
  }
  const score = (view: Viewport, rank: number, centred: number) => {
    // With a little air around what reads, so nothing ends flush against a control.
    const raw = shows(view)
    const shown = raw.map((b) => ({
      left: b.left - air,
      top: b.top - air,
      right: b.right + air,
      bottom: b.bottom + air,
    }))
    const over = [...controls, ...(cards && farAt(view.zoom) ? [] : minimap)]
    // The whole map too: a zone cut at the pane's edge reads as one that goes on out of reach.
    const map = {
      left: bounds.x * view.zoom + view.x,
      top: bounds.y * view.zoom + view.y,
      right: (bounds.x + bounds.width) * view.zoom + view.x,
      bottom: (bounds.y + bounds.height) * view.zoom + view.y,
    }
    // Each way on its own: a map too tall to fit whole still keeps whole across.
    const outside =
      (map.left < 0 || map.right > room.width ? 1 : 0) +
      (map.top < 0 || map.bottom > room.height ? 1 : 0) +
      shown.filter((b) => b.left < 0 || b.top < 0 || b.right > room.width || b.bottom > room.height)
        .length
    const covered = shown.filter((b) => sides.some((s) => meets(b, s))).length
    let hits = shown.filter((b) => over.some((c) => meets(b, c))).length
    // Cards may stand closer to each other than to a control: a few px apart still read apart.
    const apart = (b: Box) => ({
      left: b.left - 3,
      top: b.top - 3,
      right: b.right + 3,
      bottom: b.bottom + 3,
    })
    if (cards && farAt(view.zoom))
      raw.forEach((a, i) =>
        raw.slice(i + 1).forEach((b) => (hits += meets(apart(a), apart(b)) ? 1 : 0)),
      )
    const area = shown.reduce((sum, b) => sum + over.reduce((s, c) => s + shared(b, c), 0), 0)
    // The fewest things hidden under the tools, which stay; then under an open column or panel,
    // which the reader opened and closes.
    return [
      outside,
      hits,
      covered > 0 ? 1 : 0,
      covered,
      // Below the usual least zoom only to clear what it would hide; the less the better.
      Math.max(0, Math.round((least - view.zoom) * 100)),
      Math.round(area),
      -Math.round(view.zoom * 200),
      rank,
      centred,
    ]
  }
  let best: { view: Viewport; score: number[] } | null = null
  for (const { pads, rank } of regions) {
    const across = room.width - pads.left - pads.right
    const down = room.height - pads.top - pads.bottom
    const nearest = Math.min(
      1.2,
      across / Math.max(1, bounds.width),
      down / Math.max(1, bounds.height),
    )
    const top = Math.max(least, nearest)
    const zooms = [
      ...new Set([
        ...[0, 0.25, 0.5, 0.75, 1].map((t) => top - (top - least) * t),
        // Far, the cards keep their size: a little further out may still clear them all.
        ...(cards ? [0.95, 0.9, 0.85, 0.8].map((t) => Math.max(floor, least * t)) : []),
      ]),
    ]
    const steps = [0.5, 0, 1, 0.25, 0.75]
    for (const zoom of zooms) {
      // Placed by the map's bounds, and far away by the cards' too: a card hung above its zone
      // or stepped aside reaches past the map, and may need the room the map leaves.
      const xs = steps.map((t) => ({
        at: pads.left + (across - bounds.width * zoom) * t - bounds.x * zoom,
        off: Math.abs(t - 0.5),
      }))
      const ys = steps.map((t) => ({
        at: pads.top + (down - bounds.height * zoom) * t - bounds.y * zoom,
        off: Math.abs(t - 0.5),
      }))
      if (cards && farAt(zoom)) {
        const drawn = shows({ x: 0, y: 0, zoom })
        const left = Math.min(...drawn.map((b) => b.left))
        const top = Math.min(...drawn.map((b) => b.top))
        const wide = Math.max(...drawn.map((b) => b.right)) - left
        const tall = Math.max(...drawn.map((b) => b.bottom)) - top
        for (const t of steps) {
          xs.push({ at: pads.left + (across - wide) * t - left, off: Math.abs(t - 0.5) })
          ys.push({ at: pads.top + (down - tall) * t - top, off: Math.abs(t - 0.5) })
        }
        // And each card set just clear of each tool or the column, beside or below it: where a
        // card would be cut by a button, it stands wholly on one side of it.
        for (const c of [...controls, ...sides])
          for (const b of drawn) {
            xs.push(
              { at: c.right + air + 1 - b.left, off: 1 },
              { at: c.left - air - 1 - b.right, off: 1 },
            )
            ys.push(
              { at: c.bottom + air + 1 - b.top, off: 1 },
              { at: c.top - air - 1 - b.bottom, off: 1 },
            )
          }
      }
      for (const x of xs)
        for (const y of ys) {
          const view = { x: x.at, y: y.at, zoom }
          const next = score(view, rank, x.off + y.off)
          if (!best || before(next, best.score)) best = { view, score: next }
        }
    }
  }
  return best?.view ?? { x: 0, y: 0, zoom: least }
}
