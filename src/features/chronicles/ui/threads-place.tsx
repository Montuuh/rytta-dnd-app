import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  Loader,
  Menu,
  Paper,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
  useComputedColorScheme,
} from '@mantine/core'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  MiniMap,
  ConnectionMode,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeMouseHandler,
} from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import {
  Crosshair,
  Layers as LayersIcon,
  Maximize,
  Minus,
  NotebookPen,
  Pencil,
  Plus,
  Redo2,
  Search,
  LayoutGrid,
  Spline,
  SquareDashed,
  StickyNote,
  Undo2,
  Image as ImageIcon,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone, useWide } from '@/shared/ui/use-viewport'
import { useChronicleAccess, useChronicles } from '../api'
import type { Chronicle, Person } from '../domain/chronicle'
import { forceLayout } from '../domain/force-layout'
import {
  changedByOthers,
  freeSpotNear,
  groupedLayout,
  palette,
  personMatches,
  playerMap,
  tenth,
  threadMoment,
  type Point,
  type ThreadMap,
} from '../domain/threads'
import { useThreadMap, useThreadWrites } from '../threads-api'
import { useUndoNotice } from './feedback'
import { EpisodeStepper } from './episode-stepper'
import { useMapActions, type MapActions } from './map-actions'
import { Monogram } from './monogram'
import { PersonCard } from './person-card'
import {
  MapContext,
  allLayers,
  useMapView,
  monogramSize,
  type Layers,
  type MapView,
  type PanelKind,
  type PanelTarget,
} from './thread-context'
import { ThreadList } from './thread-list'
import { LineSample } from './thread-look'
import type { Box, MapNode, ThreadEdge, LinkEdge } from './thread-nodes'
import { ConnectDialog, PanelFor, PersonLead } from './thread-panels'
import { edgeTypes, nodeTypes } from './thread-types'
import { useMapSaveFailed } from './thread-words'
import './threads.css'

/** A person node's width on the map, in map units; the mark sits centred at its top. */
const personWidth = 132
/** A view change animates for `ms`, or jumps when the reader asked for reduced motion. */
const glide = (ms: number) =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms
const panelKinds: PanelKind[] = ['person', 'thread', 'kind', 'sticky', 'zone', 'plot']
// Fitting leaves room for what floats over the map: the toolbar on wide screens, the banner on others.
const fitPadding = (wide: boolean) =>
  wide
    ? ({ top: '96px', right: '48px', bottom: '48px', left: '80px' } as const)
    : ({ top: '72px', right: '32px', bottom: '72px', left: '32px' } as const)

/** RYT-214 / RYT-215: Threads, the map of who is tied to whom after the chosen episode. */
export function ThreadsPlace({
  chronicle,
  episode,
  latest,
  onEpisode,
}: {
  chronicle: Chronicle
  episode: number
  latest: number
  onEpisode: (episode: number) => void
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const query = useThreadMap()
  const full = useChronicles().data
  if (query.isPending) return <Loader aria-label={t('common.loading')} />
  if (!query.data)
    return (
      <Alert color="red" role="alert">
        <Stack gap="xs" align="flex-start">
          <Text size="sm">{t('threads.error')}</Text>
          <Button size="sm" variant="default" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </Button>
        </Stack>
      </Alert>
    )
  if (chronicle.people.length === 0)
    return (
      <Paper p="xl" className="chr-panel">
        <Stack gap="sm" align="flex-start">
          <Text>{t('threads.empty')}</Text>
          <Button component={Link} to={`/campaign/${campaign.id}/chronicles/cast`} variant="light">
            {t('threads.emptyAction')}
          </Button>
        </Stack>
      </Paper>
    )
  // The DM previewing as a Player sees exactly what a Player would.
  const map = campaign.role === 'dm' ? query.data : playerMap(query.data, full ?? chronicle)
  return (
    <ReactFlowProvider>
      <ThreadsBoard
        map={map}
        chronicle={chronicle}
        episode={episode}
        latest={latest}
        onEpisode={onEpisode}
      />
    </ReactFlowProvider>
  )
}

type Radial = { at: Point; flow: Point; personId: string | null }

function ThreadsBoard({
  map,
  chronicle,
  episode,
  latest,
  onEpisode,
}: {
  map: ThreadMap
  chronicle: Chronicle
  episode: number
  latest: number
  onEpisode: (episode: number) => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const wide = useWide()
  const scheme = useComputedColorScheme('dark')
  const flow = useReactFlow<MapNode, ThreadEdge | LinkEdge>()
  const { userId } = useChronicleAccess()
  const writes = useThreadWrites()
  const actions = useMapActions(writes)
  const failed = useMapSaveFailed()
  const undoNotice = useUndoNotice()
  const [params, setParams] = useSearchParams()
  const [viewMode, setViewMode] = useState<'map' | 'list'>('map')
  const [search, setSearch] = useState('')
  const [layers, setLayers] = useState<Layers>(allLayers)
  const [connectFrom, setConnectFrom] = useState<Person | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  const [radial, setRadial] = useState<Radial | null>(null)
  const [legendOpen, setLegendOpen] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const board = useRef<HTMLDivElement>(null)
  const side = useRef<HTMLElement>(null)
  const cancelPick = useRef<HTMLButtonElement>(null)

  // What the URL keeps: the open panel (Back closes it) and, on the phone, who the map is about.
  const target = useMemo<PanelTarget | null>(() => {
    const [kind, id] = (params.get('open') ?? '').split(':')
    return kind && id && panelKinds.includes(kind as PanelKind)
      ? { kind: kind as PanelKind, id }
      : null
  }, [params])
  const setParam = useCallback(
    (key: string, value: string | null) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          if (value) next.set(key, value)
          else next.delete(key)
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )
  const open = useCallback(
    (next: PanelTarget | null) => setParam('open', next ? `${next.kind}:${next.id}` : null),
    [setParam],
  )

  const people = useMemo(() => new Map(chronicle.people.map((p) => [p.id, p])), [chronicle.people])
  const kinds = useMemo(() => new Map(map.kinds.map((k) => [k.id, k])), [map.kinds])
  const positions = useMemo(
    () => new Map(map.positions.map((p) => [p.person_id, p])),
    [map.positions],
  )
  // People of the story at this episode: not archived and already met.
  const present = useMemo(
    () =>
      chronicle.people.filter(
        (p) => !p.archived && (p.first_episode === null || p.first_episode <= episode),
      ),
    [chronicle.people, episode],
  )
  const presentIds = useMemo(() => new Set(present.map((p) => p.id)), [present])
  const drawn = useMemo(
    () =>
      map.threads.filter(
        (thread) =>
          threadMoment(thread, episode) !== 'later' &&
          presentIds.has(thread.from_person) &&
          presentIds.has(thread.to_person),
      ),
    [episode, map.threads, presentIds],
  )

  // RYT-215: the phone opens on one person, the one with most threads unless the URL names one.
  const busiest = useMemo(() => {
    const count = new Map<string, number>()
    for (const thread of drawn)
      for (const id of [thread.from_person, thread.to_person])
        count.set(id, (count.get(id) ?? 0) + 1)
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  }, [drawn])
  const focusParam = params.get('focus')
  const focus = focusParam === 'all' ? null : (focusParam ?? (phone ? busiest : null)) || null
  const focused = focus ? people.get(focus) : undefined
  const shownIds = useMemo(() => {
    if (!focus) return presentIds
    const ids = new Set([focus])
    for (const thread of drawn)
      if (thread.from_person === focus || thread.to_person === focus) {
        ids.add(thread.from_person)
        ids.add(thread.to_person)
      }
    return ids
  }, [drawn, focus, presentIds])
  const threadsShown = useMemo(
    () =>
      drawn.filter(
        (thread) =>
          shownIds.has(thread.from_person) &&
          shownIds.has(thread.to_person) &&
          (!focus || thread.from_person === focus || thread.to_person === focus),
      ),
    [drawn, focus, shownIds],
  )
  const unplaced = present.filter((p) => !positions.has(p.id))
  const matches = useMemo(() => {
    if (!search.trim()) return null
    return new Set(present.filter((p) => personMatches(p, search)).map((p) => p.id))
  }, [present, search])

  // H12: what others change glows for a moment, with their name.
  const [lastMap, setLastMap] = useState(map)
  const [fresh, setFresh] = useState<Map<string, string>>(new Map())
  if (map !== lastMap) {
    setLastMap(map)
    const changed = changedByOthers(lastMap, map, userId)
    if (changed.size > 0) setFresh((current) => new Map([...current, ...changed]))
  }
  useEffect(() => {
    if (fresh.size === 0) return
    const timer = window.setTimeout(() => setFresh(new Map()), 4000)
    return () => window.clearTimeout(timer)
  }, [fresh])

  // H3: people with threads but no spot are placed once, grouped by place, or beside their thread.
  const tried = useRef(new Set<string>())
  useEffect(() => {
    const linked = new Set<string>()
    for (const thread of drawn) {
      linked.add(thread.from_person)
      linked.add(thread.to_person)
    }
    const waiting = present.filter(
      (p) => linked.has(p.id) && !positions.has(p.id) && !tried.current.has(p.id),
    )
    if (waiting.length === 0) return
    for (const p of waiting) tried.current.add(p.id)
    let spots: Map<string, Point>
    if (positions.size === 0) spots = groupedLayout(waiting, 'place')
    else {
      spots = new Map()
      const taken = [...positions.values()].map((p) => ({ x: p.x, y: p.y }))
      for (const person of waiting) {
        const partner = drawn
          .filter((x) => x.from_person === person.id || x.to_person === person.id)
          .map((x) => positions.get(x.from_person === person.id ? x.to_person : x.from_person))
          .find(Boolean)
        const spot = freeSpotNear(partner ?? taken[0] ?? { x: 0, y: 0 }, taken)
        taken.push(spot)
        spots.set(person.id, spot)
      }
    }
    void writes.move
      .mutateAsync(
        [...spots.entries()].map(([person_id, at]) => ({
          person_id,
          x: tenth(at.x),
          y: tenth(at.y),
          revision: null,
        })),
      )
      .catch(() => undefined)
  }, [drawn, positions, present, writes.move])

  // The map's nodes and edges at this episode, through the layers that are on.
  const resizeZone = useCallback(
    (zone: ThreadMap['zones'][number], box: Box) => {
      const before = {
        name: zone.name,
        colour: zone.colour,
        x: zone.x,
        y: zone.y,
        width: zone.width,
        height: zone.height,
      }
      void actions
        .change(t('threads.label.zone'), 'zone', zone.id, zone.revision, before, {
          ...before,
          x: tenth(box.x),
          y: tenth(box.y),
          width: tenth(Math.max(80, box.width)),
          height: tenth(Math.max(80, box.height)),
        })
        .catch(failed)
    },
    [actions, failed, t],
  )
  const built = useMemo(() => {
    const nodes: MapNode[] = []
    const edges: (ThreadEdge | LinkEdge)[] = []
    if (layers.zones && !focus)
      for (const zone of map.zones)
        nodes.push({
          id: zone.id,
          type: 'zone',
          position: { x: zone.x, y: zone.y },
          data: { zone },
          width: zone.width,
          height: zone.height,
          zIndex: -1,
          dragHandle: '.thr-zone-label',
          ariaLabel: zone.name,
          className: 'thr-zone-node',
        })
    for (const person of present) {
      const at = positions.get(person.id)
      if (!at || !shownIds.has(person.id)) continue
      nodes.push({
        id: person.id,
        type: 'person',
        position: { x: at.x, y: at.y },
        data: { person },
        width: personWidth,
        ariaLabel: person.name,
      })
    }
    const placedIds = new Set(nodes.filter((n) => n.type === 'person').map((n) => n.id))
    const shownThreads = new Set(threadsShown.map((x) => x.id))
    if (layers.notes)
      for (const sticky of map.stickies) {
        if (sticky.person_id && !placedIds.has(sticky.person_id)) continue
        if (sticky.thread_id && !shownThreads.has(sticky.thread_id)) continue
        if (focus && !sticky.person_id && !sticky.thread_id) continue
        nodes.push({
          id: sticky.id,
          type: 'sticky',
          position: { x: sticky.x, y: sticky.y },
          data: { sticky },
          ariaLabel: t('threads.note.title'),
        })
        if (sticky.person_id)
          edges.push({
            id: `link-${sticky.id}`,
            type: 'link',
            source: sticky.id,
            target: sticky.person_id,
            sourceHandle: 'a',
            targetHandle: 't',
            focusable: false,
            selectable: false,
          })
      }
    if (layers.plots)
      for (const plot of map.plots) {
        if (plot.from_episode > episode) continue
        const on = plot.people.filter((id) => placedIds.has(id))
        if (focus && !on.includes(focus)) continue
        nodes.push({
          id: plot.id,
          type: 'plot',
          position: { x: plot.x, y: plot.y },
          data: { plot },
          ariaLabel: t('threads.plot.title'),
        })
        for (const id of on)
          edges.push({
            id: `link-${plot.id}-${id}`,
            type: 'link',
            source: plot.id,
            target: id,
            sourceHandle: 'a',
            targetHandle: 't',
            focusable: false,
            selectable: false,
          })
      }
    // Several threads between the same two people bow apart, each in its lane.
    const lanes = new Map<string, string[]>()
    for (const thread of threadsShown) {
      if (!placedIds.has(thread.from_person) || !placedIds.has(thread.to_person)) continue
      const key = [thread.from_person, thread.to_person].sort().join('|')
      lanes.set(key, [...(lanes.get(key) ?? []), thread.id])
    }
    for (const thread of threadsShown) {
      const key = [thread.from_person, thread.to_person].sort().join('|')
      const lane = lanes.get(key)
      if (!lane) continue
      // A lane's bow follows the pair's order, so a reversed thread still takes its own side.
      const flip = thread.from_person > thread.to_person ? -1 : 1
      const index = lane.indexOf(thread.id)
      edges.push({
        id: thread.id,
        type: 'thread',
        source: thread.from_person,
        target: thread.to_person,
        sourceHandle: 'a',
        targetHandle: 't',
        data: {
          thread,
          lane: flip === 1 ? index : lane.length - 1 - index,
          lanes: lane.length,
        },
        focusable: false,
      })
    }
    return { nodes, edges }
  }, [episode, focus, layers, map, positions, present, shownIds, t, threadsShown])

  // A node being dragged never jumps to a position that arrives meanwhile (H12).
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>(built.nodes)
  useEffect(() => {
    setNodes((current) => {
      const before = new Map(current.map((n) => [n.id, n]))
      return built.nodes.map((node) => {
        const old = before.get(node.id)
        if (!old) return node
        return old.dragging
          ? { ...node, position: old.position, dragging: true, selected: old.selected }
          : { ...node, selected: old.selected, measured: old.measured }
      })
    })
  }, [built.nodes, setNodes])

  // H1: the map fills the screen below the page header, whatever the header holds.
  useLayoutEffect(() => {
    const node = board.current
    if (!node) return
    const measure = () => {
      const top = node.getBoundingClientRect().top + window.scrollY
      node.style.setProperty('--thr-top', `${Math.round(top)}px`)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [viewMode])

  // On the phone the view keeps names legible and lets the table pan to the rest.
  const fit = useCallback(async () => {
    const legible = phone ? 0.45 : 0.5
    await flow.fitView({
      padding: fitPadding(wide),
      duration: phone ? 0 : glide(250),
      maxZoom: 1.2,
    })
    if (flow.getZoom() >= legible) return
    // Too far to read: the phone centres on its person, wider screens on the middle of the map.
    const at = focus ? positions.get(focus) : undefined
    if (phone && at && focused)
      return void flow.setCenter(at.x + personWidth / 2, at.y + monogramSize(focused.size) / 2, {
        zoom: legible,
      })
    const bounds = flow.getNodesBounds(flow.getNodes())
    // The toolbar floats over the top of wide maps: the middle of what shows sits lower.
    const shift = wide ? 24 / legible : 0
    void flow.setCenter(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2 - shift, {
      zoom: legible,
      duration: glide(250),
    })
  }, [flow, focus, focused, phone, positions, wide])

  // The view fits who is shown when the map opens, when the focus changes and once the first
  // people are placed.
  const fitted = useRef<string | null>(null)
  const placed = positions.size > 0
  useEffect(() => {
    const key = `${focus ?? 'all'}:${placed}`
    if (fitted.current === key || nodes.length === 0) return
    fitted.current = key
    requestAnimationFrame(() => requestAnimationFrame(() => void fit()))
  }, [fit, focus, nodes.length, placed])

  // Words on the map keep a readable size when it is zoomed out (threads.css, --thr-lift).
  // Labels then fold to their mark where they would cover a person or an earlier label; the
  // full words stay in their accessible name, the panel and the list.
  const sorting = useRef<number | null>(null)
  const declutter = useCallback(() => {
    if (sorting.current !== null) return
    sorting.current = requestAnimationFrame(() => {
      sorting.current = null
      const root = frame.current
      if (!root) return
      const labels = [...root.querySelectorAll<HTMLElement>('.thr-label')]
      for (const label of labels) label.removeAttribute('data-crowded')
      const taken = [...root.querySelectorAll('.thr-person-mark, .thr-person-labels')].map((x) =>
        x.getBoundingClientRect(),
      )
      const overlaps = (a: DOMRect, b: DOMRect) =>
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      const boxes = labels.map((label) => label.getBoundingClientRect())
      labels.forEach((label, i) => {
        const box = boxes[i]!
        if (taken.some((x) => overlaps(x, box))) {
          label.setAttribute('data-crowded', '')
          taken.push(label.getBoundingClientRect())
        } else taken.push(box)
      })
    })
  }, [])
  useEffect(() => {
    declutter()
  }, [declutter, built, layers])
  const scaleText = useCallback(
    (zoom: number) => {
      frame.current?.style.setProperty('--thr-zoom', zoom.toFixed(3))
      declutter()
    },
    [declutter],
  )

  // The open panel covers the right of the map: what it edits slides into the uncovered part.
  const shown = useRef<string | null>(null)
  useEffect(() => {
    const key = target ? `${target.kind}:${target.id}` : null
    if (shown.current === key) return
    shown.current = key
    const box = frame.current?.getBoundingClientRect()
    if (!target || phone || !box) return
    // The left and right edges, on the map, of what the panel edits.
    const across = (id: string) => {
      const p = positions.get(id)
      return p ? { from: p.x, to: p.x + personWidth } : undefined
    }
    let span: { from: number; to: number } | undefined
    if (target.kind === 'person') span = across(target.id)
    else if (target.kind === 'thread') {
      const thread = map.threads.find((x) => x.id === target.id)
      const a = thread && across(thread.from_person)
      const b = thread && across(thread.to_person)
      if (a && b) span = { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) }
    } else if (target.kind === 'zone') {
      const zone = map.zones.find((x) => x.id === target.id)
      if (zone) span = { from: zone.x, to: zone.x + zone.width }
    } else {
      const mark = (target.kind === 'sticky' ? map.stickies : map.plots).find(
        (x) => x.id === target.id,
      )
      if (mark) span = { from: mark.x, to: mark.x + 180 }
    }
    if (!span) return
    const view = flow.getViewport()
    const panelLeft = box.width - Math.min(420, box.width * 0.48) - 12
    const right = view.x + span.to * view.zoom
    if (right <= panelLeft - 16) return
    // Slide left until it clears the panel, never past the left edge of the map.
    const shift = Math.min(right - (panelLeft - 16), view.x + span.from * view.zoom - 16)
    if (shift > 0) void flow.setViewport({ ...view, x: view.x - shift }, { duration: glide(250) })
  }, [flow, map, phone, positions, target])

  const viewCentre = () => {
    const box = frame.current?.getBoundingClientRect()
    return box
      ? flow.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
      : { x: 0, y: 0 }
  }
  const takenSpots = () => [...positions.values()].map((p) => ({ x: p.x, y: p.y }))
  const moveLabel = (id: string) => t('threads.label.move', { name: people.get(id)?.name ?? '' })

  const createThread = async (from: string, to: string, kindId?: string) => {
    const kind = kindId ?? map.kinds[0]?.id
    if (!kind || from === to) return
    const id = crypto.randomUUID()
    try {
      await actions.change(t('threads.label.thread'), 'thread', id, null, null, {
        from_person: from,
        to_person: to,
        kind_id: kind,
        motive: '',
        certainty: 'confirmed',
        from_episode: episode,
        until_episode: null,
        picture_id: null,
        dm_only: false,
      })
      setConnectFrom(null)
      open({ kind: 'thread', id })
    } catch (error) {
      failed(error)
    }
  }
  const place = async (person: Person, at: Point) => {
    try {
      await actions.move(t('threads.label.place', { name: person.name }), [
        { person_id: person.id, x: tenth(at.x), y: tenth(at.y), before: null },
      ])
    } catch (error) {
      failed(error)
    }
  }
  const createAt = async (what: 'sticky' | 'zone' | 'plot', at: Point, personId?: string) => {
    const id = crypto.randomUUID()
    const x = tenth(at.x)
    const y = tenth(at.y)
    try {
      if (what === 'sticky')
        await actions.change(t('threads.label.note'), 'sticky', id, null, null, {
          person_id: personId ?? null,
          thread_id: null,
          x,
          y,
          colour: 'yellow',
          body: t('threads.note.new'),
          folded: false,
          dm_only: false,
          picture_id: null,
        })
      else if (what === 'zone')
        await actions.change(t('threads.label.zone'), 'zone', id, null, null, {
          name: t('threads.zone.new'),
          colour: palette[map.zones.length % palette.length]!,
          x,
          y,
          width: 520,
          height: 360,
        })
      else
        await actions.change(t('threads.label.plot'), 'plot', id, null, null, {
          body: t('threads.plot.new'),
          people: personId ? [personId] : [],
          from_episode: episode,
          closed_episode: null,
          x,
          y,
          dm_only: false,
        })
      open({ kind: what, id })
    } catch (error) {
      failed(error)
    }
  }
  const rearrange = async (by: 'place' | 'forces') => {
    const everyone = present.filter((p) => positions.has(p.id))
    if (everyone.length === 0) return
    const origin = everyone.reduce(
      (min, p) => {
        const at = positions.get(p.id)!
        return { x: Math.min(min.x, at.x), y: Math.min(min.y, at.y) }
      },
      { x: Infinity, y: Infinity },
    )
    const spots =
      by === 'place'
        ? groupedLayout(everyone, 'place', origin)
        : forceLayout(
            everyone.map((p) => p.id),
            drawn.map((x) => ({ from: x.from_person, to: x.to_person })),
            new Map(everyone.map((p) => [p.id, positions.get(p.id)!])),
          )
    try {
      await actions.move(
        t('threads.label.moveMany'),
        everyone.map((p) => {
          const at = spots.get(p.id)!
          const was = positions.get(p.id)!
          return { person_id: p.id, x: tenth(at.x), y: tenth(at.y), before: { x: was.x, y: was.y } }
        }),
      )
      requestAnimationFrame(() => void fit())
      undoNotice(t('threads.rearranged'), async () => {
        await actions.undo().catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }
  const undoRedo = async (which: 'undo' | 'redo') => {
    try {
      const label = await actions[which]()
      if (label)
        notificationsShow(
          which === 'undo' ? t('threads.undone', { label }) : t('threads.redone', { label }),
        )
    } catch (error) {
      failed(error)
    }
  }

  const onNodeDragStop = (_: unknown, __: MapNode, dragged: MapNode[]) => {
    const persons = dragged.filter((n) => n.type === 'person')
    if (persons.length > 0) {
      const items = persons
        .map((n) => {
          const was = positions.get(n.id)
          return {
            person_id: n.id,
            x: tenth(n.position.x),
            y: tenth(n.position.y),
            before: was ? { x: was.x, y: was.y } : null,
          }
        })
        .filter((item) => !item.before || item.before.x !== item.x || item.before.y !== item.y)
      if (items.length > 0)
        void actions
          .move(
            items.length === 1 ? moveLabel(items[0]!.person_id) : t('threads.label.moveMany'),
            items,
          )
          .catch(failed)
    }
    for (const node of dragged) saveSpot(node)
  }
  const saveSpot = (node: MapNode) => {
    const x = tenth(node.position.x)
    const y = tenth(node.position.y)
    if (node.type === 'sticky') {
      const s = node.data.sticky
      if (s.x === x && s.y === y) return
      const before = {
        person_id: s.person_id,
        thread_id: s.thread_id,
        x: s.x,
        y: s.y,
        colour: s.colour,
        body: s.body,
        folded: s.folded,
        dm_only: s.dm_only,
        picture_id: s.picture?.id ?? null,
      }
      void actions
        .change(t('threads.label.note'), 'sticky', s.id, s.revision, before, { ...before, x, y })
        .catch(failed)
    } else if (node.type === 'plot') {
      const p = node.data.plot
      if (p.x === x && p.y === y) return
      const before = {
        body: p.body,
        people: p.people,
        from_episode: p.from_episode,
        closed_episode: p.closed_episode,
        x: p.x,
        y: p.y,
        dm_only: p.dm_only,
      }
      void actions
        .change(t('threads.label.plot'), 'plot', p.id, p.revision, before, { ...before, x, y })
        .catch(failed)
    } else if (node.type === 'zone') {
      const z = node.data.zone
      if (z.x === x && z.y === y) return
      resizeZone(z, { x, y, width: z.width, height: z.height })
    }
  }
  const onNodeClick: NodeMouseHandler<MapNode> = (_, node) => {
    setRadial(null)
    if (picking) {
      if (node.type === 'person' && node.id !== picking) void createThread(picking, node.id)
      setPicking(null)
      return
    }
    if (node.type === 'person' || node.type === 'sticky' || node.type === 'plot')
      open({ kind: node.type, id: node.id })
    else if (node.type === 'zone') open({ kind: 'zone', id: node.id })
  }
  const onConnect = (connection: Connection) => {
    if (connection.source && connection.target && connection.source !== connection.target)
      void createThread(connection.source, connection.target)
  }
  // Cancelling a pick gives the focus back to the person it started from.
  const cancelPicking = () => {
    const from = picking
    setPicking(null)
    if (from)
      requestAnimationFrame(() =>
        frame.current
          ?.querySelector<HTMLElement>(`.react-flow__node[data-id="${from}"]`)
          ?.focus({ preventScroll: true }),
      )
  }

  // Escape anywhere on the board closes the side panel, unless it is closing a list, menu or
  // dialog of its own.
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !target || phone || event.defaultPrevented) return
    const from = event.target as HTMLElement
    if (from.closest('[aria-expanded="true"], [role="dialog"], [role="menu"]')) return
    open(null)
  }

  // The side panel takes the focus when it opens and gives it back to what opened it on close.
  const opener = useRef<HTMLElement | null>(null)
  const openKey = target ? `${target.kind}:${target.id}` : null
  useEffect(() => {
    if (phone) return
    const active = document.activeElement
    if (openKey) {
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        !side.current?.contains(active)
      )
        opener.current = active
      requestAnimationFrame(() => {
        if (side.current && !side.current.contains(document.activeElement))
          side.current.focus({ preventScroll: true })
      })
    } else if (opener.current) {
      const back = opener.current
      opener.current = null
      requestAnimationFrame(() => {
        if (side.current?.contains(document.activeElement)) return
        if (back.isConnected) back.focus({ preventScroll: true })
        else frame.current?.querySelector<HTMLElement>('.react-flow__node')?.focus()
      })
    }
  }, [openKey, phone])

  // RYT-215: after a long press the finger may slide to Thread and on to a person to connect them.
  const drag = useRef<{ pointerId: number; personId: string; armed: boolean } | null>(null)
  const connect = useRef<(from: string, to: string) => void>(() => undefined)
  useEffect(() => {
    connect.current = (from, to) => void createThread(from, to)
  })
  useEffect(() => {
    const under = (event: PointerEvent) =>
      document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null
    const ours = (event: PointerEvent | TouchEvent) =>
      drag.current !== null &&
      (!('pointerId' in event) || event.pointerId === drag.current.pointerId)
    // While the finger draws a thread, the map neither pans nor drags the person.
    const hold = (event: TouchEvent) => {
      if (!ours(event)) return
      event.stopPropagation()
      if (event.cancelable) event.preventDefault()
    }
    const move = (event: PointerEvent) => {
      const gesture = drag.current
      if (!gesture || !ours(event)) return
      event.stopPropagation()
      if (gesture.armed) return
      if (under(event)?.closest<HTMLElement>('[data-radial]')?.dataset.radial !== 'thread') return
      gesture.armed = true
      setRadial(null)
      setPicking(gesture.personId)
    }
    const up = (event: PointerEvent) => {
      const gesture = drag.current
      if (!gesture || !ours(event)) return
      drag.current = null
      const there = under(event)
      if (!gesture.armed) {
        // Released over another item: it runs; released anywhere else, the menu stays for a tap.
        there?.closest<HTMLButtonElement>('[data-radial]:not([data-radial="thread"])')?.click()
        return
      }
      const to = there?.closest('.react-flow__node-person')?.getAttribute('data-id')
      if (!to || to === gesture.personId) return
      event.stopPropagation()
      setPicking(null)
      connect.current(gesture.personId, to)
    }
    const stop = (event: PointerEvent) => {
      if (ours(event)) drag.current = null
    }
    window.addEventListener('touchmove', hold, { capture: true, passive: false })
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', stop, true)
    return () => {
      window.removeEventListener('touchmove', hold, { capture: true })
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', stop, true)
    }
  }, [])

  const openRadial = useCallback(
    (personId: string | null, at: Point, pointerId?: number) => {
      const box = frame.current?.getBoundingClientRect()
      if (!box) return
      drag.current =
        personId && pointerId !== undefined ? { pointerId, personId, armed: false } : null
      setRadial({
        personId,
        at: { x: at.x - box.left, y: at.y - box.top },
        flow: flow.screenToFlowPosition(at),
      })
    },
    [flow],
  )

  // Keyboard: Enter opens the focused element, arrows move it (saved when the key is released),
  // Ctrl+Z and Ctrl+Shift+Z undo and redo, Escape leaves picking.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const field = (event.target as HTMLElement).closest('input, textarea, [contenteditable]')
    if (field) return
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      void undoRedo(event.shiftKey ? 'redo' : 'undo')
      return
    }
    if (event.key === 'Escape' && (picking || radial)) {
      event.preventDefault()
      setPicking(null)
      setRadial(null)
      return
    }
    if (event.key === 'Enter') {
      const id = (event.target as HTMLElement).closest('.react-flow__node')?.getAttribute('data-id')
      const node = id ? nodes.find((n) => n.id === id) : undefined
      if (node) onNodeClick(event as never, node)
    }
  }
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.key.startsWith('Arrow')) return
    const moved = flow.getNodes().filter((n) => n.selected)
    if (moved.length > 0) onNodeDragStop(null, moved[0]!, moved)
  }

  const view: MapView = {
    map,
    chronicle,
    episode,
    kinds,
    people,
    layers,
    phone,
    fresh,
    matches,
    picking,
    open,
    pick: (id) => {
      setRadial(null)
      setPicking(id)
    },
    radial: (id, at, pointerId) => openRadial(id, at, pointerId),
    resizeZone,
  }

  const panelPerson = (person: Person) => (
    <PersonCard
      key={person.id}
      person={person}
      episode={episode}
      dm={chronicle.dm}
      onClose={() => open(null)}
      lead={
        <PersonLead
          person={person}
          placed={positions.has(person.id)}
          onConnect={() => setConnectFrom(person)}
          onFocus={() => {
            setParam('focus', person.id)
            if (phone) open(null)
          }}
          onTakeOff={() => {
            const was = positions.get(person.id)
            void actions
              .move(moveLabel(person.id), [
                {
                  person_id: person.id,
                  x: null,
                  y: null,
                  before: was ? { x: was.x, y: was.y } : null,
                },
              ])
              .catch(failed)
          }}
        />
      }
    />
  )
  const panel = target ? (
    <PanelFor
      target={target}
      actions={actions}
      onClose={() => open(null)}
      personPanel={panelPerson}
    />
  ) : null

  return (
    <MapContext.Provider value={view}>
      <div ref={board} className="thr-board" data-view={viewMode} onKeyDown={closeOnEscape}>
        <Toolbar
          episode={episode}
          latest={latest}
          onEpisode={onEpisode}
          viewMode={viewMode}
          onViewMode={setViewMode}
          search={search}
          onSearch={setSearch}
          noMatch={matches !== null && matches.size === 0}
          onFind={() => {
            const first = present.find((p) => matches?.has(p.id) && positions.has(p.id))
            if (!first) return
            if (phone) setParam('focus', first.id)
            const at = positions.get(first.id)!
            void flow.setCenter(at.x + personWidth / 2, at.y + monogramSize(first.size) / 2, {
              zoom: Math.max(flow.getZoom(), 1),
              duration: glide(300),
            })
          }}
          layers={layers}
          onLayers={setLayers}
          actions={actions}
          onUndoRedo={undoRedo}
          onRearrange={rearrange}
          onAdd={(what) => void createAt(what, freeSpotNear(viewCentre(), takenSpots()))}
        />
        {viewMode === 'list' ? (
          <div className="thr-list-layout" data-detail={panel && !phone ? true : undefined}>
            <ThreadList people={present} onConnect={setConnectFrom} />
            {!phone && panel && (
              <aside ref={side} className="thr-side" tabIndex={-1}>
                {panel}
              </aside>
            )}
          </div>
        ) : (
          <div
            className="thr-frame"
            ref={frame}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes('application/x-rytta-person'))
                event.preventDefault()
            }}
            onDrop={(event) => {
              const id = event.dataTransfer.getData('application/x-rytta-person')
              const person = people.get(id)
              if (!person) return
              event.preventDefault()
              const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
              void place(person, {
                x: at.x - personWidth / 2,
                y: at.y - monogramSize(person.size) / 2,
              })
            }}
          >
            <div className="thr-canvas">
              <ReactFlow<MapNode, ThreadEdge | LinkEdge>
                nodes={nodes}
                edges={built.edges}
                onNodesChange={onNodesChange}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                onNodeDragStop={onNodeDragStop}
                onNodeClick={onNodeClick}
                onEdgeClick={(_, edge: Edge) =>
                  edge.type === 'thread' && open({ kind: 'thread', id: edge.id })
                }
                onPaneClick={() => {
                  setRadial(null)
                  setPicking(null)
                }}
                onNodeContextMenu={(event, node) => {
                  if (node.type !== 'person') return
                  event.preventDefault()
                  openRadial(node.id, { x: event.clientX, y: event.clientY })
                }}
                onPaneContextMenu={(event) => {
                  event.preventDefault()
                  openRadial(null, { x: event.clientX, y: event.clientY })
                }}
                onConnect={onConnect}
                onKeyDown={onKeyDown}
                onKeyUp={onKeyUp}
                connectionMode={ConnectionMode.Loose}
                connectionRadius={36}
                forceColorMode={scheme}
                minZoom={0.15}
                maxZoom={2.2}
                zoomOnDoubleClick={false}
                deleteKeyCode={null}
                nodesFocusable
                edgesFocusable={false}
                onlyRenderVisibleElements
                proOptions={{ hideAttribution: true }}
                aria-label={t('threads.mapLabel')}
                onMove={(_, viewport) => scaleText(viewport.zoom)}
                onInit={(instance) => scaleText(instance.getZoom())}
                ariaLabelConfig={{
                  'node.a11yDescription.default': t('threads.a11y.node'),
                  'node.a11yDescription.keyboardDisabled': t('threads.a11y.nodeFixed'),
                  'node.a11yDescription.ariaLiveMessage': () => t('threads.a11y.moved'),
                  'handle.ariaLabel': t('threads.dropOnPerson'),
                  'minimap.ariaLabel': t('threads.minimap'),
                }}
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={28}
                  size={1.4}
                  color="var(--thr-dot)"
                />
                {!phone && (
                  <MiniMap
                    pannable
                    zoomable
                    position="bottom-right"
                    className="thr-minimap"
                    nodeStrokeWidth={0}
                    nodeColor={(node) => (node.type === 'zone' ? 'transparent' : 'var(--thr-ink)')}
                    maskColor="var(--thr-mask)"
                  />
                )}
              </ReactFlow>
              <Legend
                open={legendOpen}
                onToggle={() => setLegendOpen((o) => !o)}
                actions={actions}
                onFit={() => void fit()}
              />
              {focused && !picking && (
                <div className="thr-banner" role="status">
                  <span className="user-copy">{t('threads.focusing', { name: focused.name })}</span>
                  <Button
                    variant="default"
                    size="compact-md"
                    onClick={() => setParam('focus', 'all')}
                  >
                    {t('threads.focusAll')}
                  </Button>
                </div>
              )}
              {picking && (
                <div
                  className="thr-banner is-picking"
                  role="status"
                  onKeyDown={(event) => {
                    if (event.key !== 'Escape' || event.defaultPrevented) return
                    if ((event.target as HTMLElement).closest('[aria-expanded="true"]')) return
                    event.preventDefault()
                    cancelPicking()
                  }}
                >
                  <span className="user-copy">
                    {t('threads.pickTarget', { name: people.get(picking)?.name ?? '' })}
                  </span>
                  {/* Anyone, also people the focused view does not show. */}
                  <Select
                    className="thr-pick-search"
                    aria-label={t('threads.pickSearch')}
                    placeholder={t('threads.pickSearch')}
                    searchable
                    value={null}
                    data={present
                      .filter((p) => p.id !== picking)
                      .map((p) => ({ value: p.id, label: p.name }))}
                    onChange={(id) => {
                      if (!id) return
                      setPicking(null)
                      void createThread(picking, id)
                    }}
                  />
                  <ActionIcon
                    ref={cancelPick}
                    variant="subtle"
                    color="gray"
                    size={44}
                    aria-label={t('common.cancel')}
                    onClick={cancelPicking}
                  >
                    <X size={20} aria-hidden="true" />
                  </ActionIcon>
                </div>
              )}
              {radial && (
                <RadialMenu
                  radial={radial}
                  person={radial.personId ? (people.get(radial.personId) ?? null) : null}
                  onClose={() => setRadial(null)}
                  onEdit={(id) => open({ kind: 'person', id })}
                  onThread={(id) => {
                    setRadial(null)
                    setPicking(id)
                    // The pick notice takes the focus, so Escape cancels it.
                    requestAnimationFrame(() => cancelPick.current?.focus())
                  }}
                  onFocus={(id) => setParam('focus', id)}
                  onCreate={(what, personId) => {
                    const at = personId
                      ? freeSpotNear(positions.get(personId) ?? radial.flow, takenSpots(), 150)
                      : radial.flow
                    void createAt(what, at, personId ?? undefined)
                  }}
                />
              )}
            </div>
            {!focus && unplaced.length > 0 && (
              <FootRow
                people={unplaced}
                onPlace={(person) => void place(person, freeSpotNear(viewCentre(), takenSpots()))}
              />
            )}
            {!phone && panel && (
              <aside ref={side} className="thr-panel" tabIndex={-1}>
                {panel}
              </aside>
            )}
          </div>
        )}
        {phone && (
          <Drawer
            opened={panel !== null}
            onClose={() => open(null)}
            position="bottom"
            size="auto"
            withCloseButton={false}
            aria-label={t('threads.sheet')}
            classNames={{ content: 'chr-sheet', body: 'chr-sheet-body' }}
          >
            {panel}
          </Drawer>
        )}
        <ConnectDialog
          from={connectFrom}
          onClose={() => setConnectFrom(null)}
          onCreate={(from, to, kind) => createThread(from, to, kind)}
        />
      </div>
    </MapContext.Provider>
  )
}

function notificationsShow(message: string) {
  void import('@mantine/notifications').then(({ notifications }) =>
    notifications.show({ message, autoClose: 3000 }),
  )
}

/** H1: the floating toolbar: the moment, search, map or list, layers, undo, rearrange, add. */
function Toolbar({
  episode,
  latest,
  onEpisode,
  viewMode,
  onViewMode,
  search,
  onSearch,
  noMatch,
  onFind,
  layers,
  onLayers,
  actions,
  onUndoRedo,
  onRearrange,
  onAdd,
}: {
  episode: number
  latest: number
  onEpisode: (episode: number) => void
  viewMode: 'map' | 'list'
  onViewMode: (mode: 'map' | 'list') => void
  search: string
  onSearch: (value: string) => void
  noMatch: boolean
  onFind: () => void
  layers: Layers
  onLayers: (layers: Layers) => void
  actions: MapActions
  onUndoRedo: (which: 'undo' | 'redo') => Promise<void>
  onRearrange: (by: 'place' | 'forces') => Promise<void>
  onAdd: (what: 'sticky' | 'zone' | 'plot') => void
}) {
  const { t } = useTranslation()
  const undo = actions.undoLabel
    ? t('threads.undoNamed', { label: actions.undoLabel })
    : t('threads.undo')
  const redo = actions.redoLabel
    ? t('threads.redoNamed', { label: actions.redoLabel })
    : t('threads.redo')
  return (
    <div className="thr-toolbar" role="toolbar" aria-label={t('threads.toolbar')}>
      <EpisodeStepper episode={episode} latest={latest} onChange={onEpisode} />
      <TextInput
        className="thr-search"
        type="search"
        aria-label={t('threads.search')}
        placeholder={t('threads.searchPlaceholder')}
        leftSection={<Search size={16} aria-hidden="true" />}
        value={search}
        error={noMatch ? t('threads.searchNone') : undefined}
        onChange={(event) => onSearch(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onFind()
        }}
      />
      <SegmentedControl
        aria-label={t('threads.view.label')}
        value={viewMode}
        onChange={(value) => onViewMode(value as 'map' | 'list')}
        data={[
          { value: 'map', label: t('threads.view.map') },
          { value: 'list', label: t('threads.view.list') },
        ]}
      />
      <div className="thr-tools">
        <Popover position="bottom-end" withinPortal>
          <Popover.Target>
            <Tooltip label={t('threads.layers')}>
              <ActionIcon variant="default" size={44} aria-label={t('threads.layers')}>
                <LayersIcon size={20} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Popover.Target>
          <Popover.Dropdown>
            <Stack gap="sm" role="group" aria-label={t('threads.layers')}>
              {(['notes', 'milestones', 'plots', 'zones'] as const).map((layer) => (
                <Checkbox
                  key={layer}
                  label={t(`threads.layer.${layer}`)}
                  checked={layers[layer]}
                  onChange={(event) =>
                    onLayers({ ...layers, [layer]: event.currentTarget.checked })
                  }
                />
              ))}
            </Stack>
          </Popover.Dropdown>
        </Popover>
        <Tooltip label={undo}>
          <ActionIcon
            variant="default"
            size={44}
            aria-label={undo}
            disabled={!actions.undoLabel}
            onClick={() => void onUndoRedo('undo')}
          >
            <Undo2 size={20} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={redo}>
          <ActionIcon
            variant="default"
            size={44}
            aria-label={redo}
            disabled={!actions.redoLabel}
            onClick={() => void onUndoRedo('redo')}
          >
            <Redo2 size={20} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <Button variant="default" leftSection={<LayoutGrid size={16} aria-hidden="true" />}>
              {t('threads.rearrange')}
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item onClick={() => void onRearrange('place')}>
              {t('threads.rearrange.place')}
            </Menu.Item>
            <Menu.Item onClick={() => void onRearrange('forces')}>
              {t('threads.rearrange.forces')}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <Button leftSection={<Plus size={16} aria-hidden="true" />}>{t('threads.add')}</Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<StickyNote size={16} aria-hidden="true" />}
              onClick={() => onAdd('sticky')}
            >
              {t('threads.add.note')}
            </Menu.Item>
            <Menu.Item
              leftSection={<SquareDashed size={16} aria-hidden="true" />}
              onClick={() => onAdd('zone')}
            >
              {t('threads.add.zone')}
            </Menu.Item>
            <Menu.Item
              leftSection={<NotebookPen size={16} aria-hidden="true" />}
              onClick={() => onAdd('plot')}
            >
              {t('threads.add.plot')}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
    </div>
  )
}

/** H1 and H7: the kinds of thread, each opening its editor, and the zoom beside them. */
function Legend({
  open,
  onToggle,
  actions,
  onFit,
}: {
  open: boolean
  onToggle: () => void
  actions: MapActions
  onFit: () => void
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const flow = useReactFlow()
  const failed = useMapSaveFailed()
  const create = async () => {
    const names = new Set(view.map.kinds.map((k) => k.name.toLowerCase()))
    let name = t('threads.kind.new')
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${t('threads.kind.new')} ${n}`
    const id = crypto.randomUUID()
    try {
      await actions.change(t('threads.label.kind', { name }), 'kind', id, null, null, {
        name,
        colour: palette[view.map.kinds.length % palette.length]!,
        stroke: 'solid',
        width: 2,
        arrow: 'none',
        icon: null,
        position: Math.min(999, view.map.kinds.length),
      })
      view.open({ kind: 'kind', id })
    } catch (error) {
      failed(error)
    }
  }
  const uses = new Map<string, number>()
  for (const thread of view.map.threads)
    if (threadMoment(thread, view.episode) === 'active')
      uses.set(thread.kind_id, (uses.get(thread.kind_id) ?? 0) + 1)
  return (
    <div className="thr-legend-dock">
      <div className="thr-zoom" role="group" aria-label={t('threads.zoom')}>
        <Tooltip label={t('threads.zoomIn')} position="right">
          <ActionIcon
            variant="default"
            className="thr-zoom-step"
            size={44}
            aria-label={t('threads.zoomIn')}
            onClick={() => void flow.zoomIn({ duration: glide(150) })}
          >
            <Plus size={18} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t('threads.zoomOut')} position="right">
          <ActionIcon
            variant="default"
            className="thr-zoom-step"
            size={44}
            aria-label={t('threads.zoomOut')}
            onClick={() => void flow.zoomOut({ duration: glide(150) })}
          >
            <Minus size={18} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t('threads.fit')} position="right">
          <ActionIcon variant="default" size={44} aria-label={t('threads.fit')} onClick={onFit}>
            <Maximize size={18} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
      </div>
      <section
        className="thr-legend"
        data-open={open || undefined}
        aria-labelledby="thr-legend-title"
      >
        <button
          type="button"
          id="thr-legend-title"
          className="thr-legend-toggle"
          aria-expanded={open}
          aria-controls="thr-legend-list"
          onClick={onToggle}
        >
          <Spline size={16} aria-hidden="true" />
          {t('threads.legend')}
        </button>
        {open && (
          <div id="thr-legend-list">
            <ul className="thr-legend-list">
              {view.map.kinds.map((kind) => (
                <li key={kind.id}>
                  <button
                    type="button"
                    className="thr-legend-row"
                    aria-label={t('threads.kind.edit', { name: kind.name })}
                    onClick={() => view.open({ kind: 'kind', id: kind.id })}
                  >
                    <LineSample kind={kind} />
                    <span className="user-copy">{kind.name}</span>
                    <span className="thr-legend-count">{uses.get(kind.id) ?? 0}</span>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="thr-legend-add" onClick={() => void create()}>
              <Plus size={16} aria-hidden="true" />
              {t('threads.newKind')}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}

/** H4 B: people not on the map wait at its foot; a tap places them, a drag drops them. */
function FootRow({ people, onPlace }: { people: Person[]; onPlace: (person: Person) => void }) {
  const { t } = useTranslation()
  return (
    <section className="thr-row" aria-labelledby="thr-row-title">
      <h2 id="thr-row-title" className="thr-row-title">
        {t('threads.row')}
      </h2>
      <ul className="thr-row-list">
        {people
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((person) => (
            <li key={person.id}>
              <button
                type="button"
                className="thr-row-person"
                draggable
                aria-label={t('threads.row.place', { name: person.name })}
                onDragStart={(event) => {
                  event.dataTransfer.setData('application/x-rytta-person', person.id)
                  event.dataTransfer.effectAllowed = 'move'
                }}
                onClick={() => onPlace(person)}
              >
                <Monogram person={person} />
                <span className="user-copy">{person.name}</span>
              </button>
            </li>
          ))}
      </ul>
    </section>
  )
}

/** RYT-215: a long press opens five actions around the finger; on the map's paper, three to add. */
function RadialMenu({
  radial,
  person,
  onClose,
  onEdit,
  onThread,
  onFocus,
  onCreate,
}: {
  radial: Radial
  person: Person | null
  onClose: () => void
  onEdit: (id: string) => void
  onThread: (id: string) => void
  onFocus: (id: string) => void
  onCreate: (what: 'sticky' | 'zone' | 'plot', personId: string | null) => void
}) {
  const { t } = useTranslation()
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus(), [])
  const items = person
    ? [
        {
          key: 'edit',
          icon: Pencil,
          label: t('threads.radial.edit'),
          run: () => onEdit(person.id),
        },
        {
          key: 'thread',
          icon: Spline,
          label: t('threads.radial.thread'),
          run: () => onThread(person.id),
        },
        {
          key: 'picture',
          icon: ImageIcon,
          label: t('threads.radial.picture'),
          run: () => onEdit(person.id),
        },
        {
          key: 'note',
          icon: StickyNote,
          label: t('threads.radial.note'),
          run: () => onCreate('sticky', person.id),
        },
        {
          key: 'focus',
          icon: Crosshair,
          label: t('threads.radial.focus'),
          run: () => onFocus(person.id),
        },
      ]
    : [
        {
          key: 'note',
          icon: StickyNote,
          label: t('threads.add.note'),
          run: () => onCreate('sticky', null),
        },
        {
          key: 'zone',
          icon: SquareDashed,
          label: t('threads.add.zone'),
          run: () => onCreate('zone', null),
        },
        {
          key: 'plot',
          icon: NotebookPen,
          label: t('threads.add.plot'),
          run: () => onCreate('plot', null),
        },
      ]
  const radius = 78
  return (
    <>
      <button
        type="button"
        className="thr-radial-scrim"
        aria-label={t('common.close')}
        tabIndex={-1}
        onClick={onClose}
      />
      <div
        className="thr-radial"
        role="menu"
        aria-label={person ? t('threads.radial.label', { name: person.name }) : t('threads.add')}
        style={{ left: radial.at.x, top: radial.at.y }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose()
          }
        }}
      >
        {items.map((item, index) => {
          // The items fan over the top half first, so a thumb does not hide them.
          const angle = -Math.PI / 2 + (index - (items.length - 1) / 2) * (Math.PI / 3.2)
          const Icon = item.icon
          return (
            <button
              key={item.key}
              ref={index === 0 ? first : undefined}
              type="button"
              role="menuitem"
              className="thr-radial-item"
              data-radial={item.key}
              style={{
                transform: `translate(${Math.cos(angle) * radius}px, ${Math.sin(angle) * radius}px)`,
              }}
              onClick={() => {
                onClose()
                item.run()
              }}
            >
              <Icon size={20} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </>
  )
}
